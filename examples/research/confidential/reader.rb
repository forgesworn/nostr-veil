# Recompute the LSAG challenge chain for public synthetic test vectors.
require "json"
require "openssl"

class LSAGReference
  FIELD32 = /\A[0-9a-f]{64}\z/
  X_ONLY = FIELD32
  COMPRESSED = /\A0[23][0-9a-f]{64}\z/
  POINT_DOMAIN = "secp256k1-hash-to-point-v1".b

  def initialize
    @group = OpenSSL::PKey::EC::Group.new("secp256k1")
    @generator = @group.generator
    @order = @group.order.to_i
  end

  def valid?(signature)
    ring = signature.fetch("ring")
    responses = signature.fetch("responses")
    message = signature.fetch("message").encode("UTF-8").b
    election = signature.fetch("electionId").encode("UTF-8").b
    domain = signature.fetch("domain", "lsag-v1").encode("UTF-8").b
    image = signature.fetch("keyImage")
    return false unless (2..1000).cover?(ring.size) && responses.size == ring.size
    return false unless ring.all? { |key| X_ONLY.match?(key) } && ring.map(&:downcase).uniq.size == ring.size
    return false unless (1..512).cover?(election.bytesize) && message.bytesize <= 65536
    return false unless COMPRESSED.match?(image)

    public_keys = ring.map { |hex| [hex].pack("H*") }
    ring_bytes = public_keys.join
    image_point = point([image].pack("H*"))
    first = canonical_scalar(signature.fetch("c0"))
    challenge = first
    public_keys.zip(responses).each do |key, hex_response|
      public_point = point("\x02".b + key)
      election_point = member_point("\x02".b + key, election)
      response = bn(canonical_scalar(hex_response))
      scalar = bn(challenge)
      left = @generator.mul(response).add(public_point.mul(scalar))
      right = election_point.mul(response).add(image_point.mul(scalar))
      return false if left.infinity? || right.infinity?
      transcript = [domain, message, ring_bytes,
        left.to_octet_string(:compressed), right.to_octet_string(:compressed)].map do |field|
        [field.bytesize].pack("N") + field
      end.join
      challenge = OpenSSL::Digest::SHA256.digest(transcript).unpack1("H*").to_i(16) % @order
    end
    challenge == first
  rescue ArgumentError, OpenSSL::OpenSSLError
    false
  end

  private

  def canonical_scalar(hex)
    raise ArgumentError, "Malformed scalar" unless FIELD32.match?(hex)
    value = hex.to_i(16)
    raise ArgumentError, "Scalar outside the group order" unless value < @order
    value
  end

  def bn(number)
    OpenSSL::BN.new(number.to_s, 10)
  end

  def point(bytes)
    result = OpenSSL::PKey::EC::Point.new(@group, OpenSSL::BN.new(bytes, 2))
    raise ArgumentError, "Non-curve point" unless result.on_curve? && !result.infinity?
    result
  end

  def member_point(public_key, election)
    input = POINT_DOMAIN + public_key + election
    256.times do |counter|
      digest = OpenSSL::Digest::SHA256.digest(input + [counter].pack("C"))
      begin
        return point("\x02".b + digest)
      rescue OpenSSL::OpenSSLError, ArgumentError
        next
      end
    end
    raise ArgumentError, "No curve point in the permitted counter range"
  end
end

# Check the private ballot transcript using only OpenSSL and Ruby. This is an
# interoperability reference for the controlled example, not a network parser.
class TallyReader < LSAGReference
  Rejected = Class.new(StandardError)
  HEX64 = /\A[0-9a-f]{128}\z/
  FIELD_PRIME = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f
  CHALLENGE_TAG = OpenSSL::Digest::SHA256.digest("BIP0340/challenge").freeze

  private

  def demand(condition, message)
    raise Rejected, message unless condition
  end

  def fields(row, *names)
    demand(row.is_a?(Hash) && row.keys.sort == names.sort, "Unexpected fields")
    row.fetch_values(*names)
  end

  def timestamp?(v)
    v.is_a?(Integer) && v.between?(0, 9_007_199_254_740_991)
  end

  def valid_publisher_signature?(signature, pubkey, digest)
    return false unless HEX64.match?(signature) && FIELD32.match?(pubkey)
    r, s = signature[0, 64], signature[64, 64]
    return false if r.to_i(16) >= FIELD_PRIME || s.to_i(16) >= @order

    r_bytes, key_bytes = [r, pubkey].map { |hex| [hex].pack("H*") }
    public_key = OpenSSL::PKey::EC::Point.new(@group, OpenSSL::BN.new("\x02".b + key_bytes, 2))
    challenge = OpenSSL::Digest::SHA256.hexdigest(CHALLENGE_TAG * 2 + r_bytes + key_bytes + digest).to_i(16) % @order
    response = @group.generator.mul(OpenSSL::BN.new(s, 16))
    inverse = public_key.mul(OpenSSL::BN.new(((-challenge) % @order).to_s))
    point = response.add(inverse)
    !point.infinity? && point.to_octet_string(:compressed) == "\x02".b + r_bytes
  rescue OpenSSL::OpenSSLError
    false
  end

  def hash_fields(*values)
    OpenSSL::Digest::SHA256.hexdigest(JSON.generate(["nostr-veil:research:confidential:v1", *values]))
  end

  def signed(key, hash, signature)
    demand(valid_publisher_signature?(signature, key, [hash].pack("H*")), "Schnorr signature")
  end

  def hex(point)
    point.to_octet_string(:compressed).unpack1("H*")
  end

  def decode(value)
    demand(COMPRESSED.match?(value) && value == value.downcase, "Point")
    point([value].pack("H*"))
  end

  def rebuild(h, x, y, c, z)
    [hex(@generator.mul(bn(z)).add(x.mul(bn(c)))), hex(h.mul(bn(z)).add(y.mul(bn(c))))]
  end

  def ballot(id, ring, joint, record)
    image, pad, data, proof, c0, responses = fields(record, "image", "pad", "data", "proof", "c0", "responses")
    r, ciphertext = decode(pad), decode(data)
    demand(proof.is_a?(Array) && proof.size == 4 && responses.is_a?(Array), "Choice vector")
    a, b, c, d = proof.map { |value| canonical_scalar(value) }
    zero = rebuild(joint, r, ciphertext, a, b)
    one = rebuild(joint, r, ciphertext.add(@generator.dup.invert!), c, d)
    challenge = hash_fields("choice", id, image, pad, data, *zero, *one).to_i(16)
    demand((a + c) % @order == challenge % @order, "Binary choice")
    message = hash_fields("eligible", id, image, pad, data, proof)
    demand(valid?("keyImage" => image, "message" => message, "ring" => ring,
      "electionId" => id, "c0" => c0, "responses" => responses), "LSAG")
    [hash_fields("ballot", message, c0, responses), r, ciphertext]
  end

  def observed(plan, election, id, receipts, seals, ids, now)
    witnesses = plan.fetch("witnesses")
    keys = election.fetch("voters").sort
    opens, closes, collector = election.fetch_values("opensAt", "closesAt", "collector")
    deadline = plan.fetch("appealsUntil")
    demand(plan == { "kind" => "encrypted", "subject" => id, "collector" => collector, "members" => keys,
      "witnesses" => witnesses, "opensAt" => opens, "closesAt" => closes, "appealsUntil" => deadline }, "Plan")
    demand(timestamp?(now) && timestamp?(deadline) && closes < deadline && deadline <= now, "Appeal window")
    demand(witnesses.uniq.size == 2 && witnesses.size == 2, "Witnesses")
    demand(receipts.map { |r| r["id"] }.sort == ids.sort, "Inclusion")
    hashes = receipts.map do |r|
      time, = fields(r, "receivedAt", "id", "signature")
      demand(time.is_a?(Integer) && time >= opens && time < closes, "Receipt time")
      hash = hash_fields("receipt", id, r.fetch("id"), time)
      signed(collector, hash, r.fetch("signature"))
      hash
    end.sort
    pin = hash_fields("private-receipts", "encrypted", id, collector, witnesses, opens, closes, deadline, keys)
    commitment = hash_fields("witnessed-close", pin, hashes)
    demand(seals.map { |s| s["witness"] }.sort == witnesses.sort, "Witness quorum")
    seals.each do |s|
      fields(s, "witness", "commitment", "signature")
      demand(s.fetch("commitment") == commitment, "Conflicting receipts")
      signed(s.fetch("witness"), commitment, s.fetch("signature"))
    end
    hashes
  end

  public

  def verify(record, now: Time.now.to_i)
    election, ballots, receipts, plan, seals, shares, result = fields(record, "election", "ballots", "receipts", "plan", "seals", "shares", "result")
    round, question, opens, closes, voters, collector, appointed = fields(election,
      "round", "question", "opensAt", "closesAt", "voters", "collector", "trustees")
    demand([ballots, receipts, seals, shares, voters, appointed, plan.fetch("witnesses")].all? { |v| v.is_a?(Array) }, "Lists")
    demand(timestamp?(opens) && timestamp?(closes) && opens < closes, "Voting window")
    [round, question].each do |text|
      demand(text.is_a?(String) && text.encode("UTF-16LE").bytesize <= 1024 &&
        text.match?(/[^\p{Z}\u0009-\u000d\ufeff]/), "Text")
    end
    ring = voters.sort
    trustees = appointed.map do |t|
      key, = fields(t, "point", "possession")
      signed(key[2..], hash_fields("trustee", key), t.fetch("possession"))
      key
    end
    roles = [*ring, collector, *trustees.map { |t| t[2..] }, *plan.fetch("witnesses")]
    demand(roles.uniq == roles && trustees.size == 2 && ring.size.between?(3, 16), "Roles")
    roles.each { |key| demand(FIELD32.match?(key), "Public key") }
    joint = trustees.map { |value| decode(value) }.reduce(&:add)
    demand(!joint.infinity? && ballots.size.between?(3, ring.size), "Turnout")
    demand(ballots.map { |b| hex(decode(b.fetch("image"))) }.uniq.size == ballots.size, "Duplicate image")
    circle = OpenSSL::Digest::SHA256.hexdigest(ring.join(":"))
    id = hash_fields("election", *election.fetch_values("round", "question", "opensAt", "closesAt"),
      circle, election.fetch("collector"), trustees)
    ids, pads, data = ballots.map { |b| ballot(id, ring, joint, b) }.transpose
    a, total = pads.reduce(&:add), data.reduce(&:add)
    demand(!a.infinity? && !total.infinity?, "Aggregate")
    hashes = observed(plan, election, id, receipts, seals, ids, now)
    close = hash_fields("close", id, hashes, hex(a), hex(total))
    demand(shares.map { |s| s["trustee"] }.sort == trustees.sort, "Trustee quorum")
    shares.each do |s|
      trustee, factor, proof = fields(s, "trustee", "factor", "proof")
      demand(proof.is_a?(Array) && proof.size == 2, "Share vector")
      c, z = proof.map { |v| canonical_scalar(v) }
      points = rebuild(a, decode(trustee), decode(factor), c, z)
      demand(c == hash_fields("share", close, trustee, hex(a), factor, *points).to_i(16) % @order, "Share")
      total = total.add(decode(factor).invert!)
    end
    count = (0..ballots.size).find { |value| @generator.mul(bn(value)) == total }
    demand(count, "Tally")
    expected = { "ayes" => count, "noes" => ballots.size - count, "turnout" => ballots.size }
    demand(result.eql?(expected), "Published total")
    result
  rescue ArgumentError, TypeError, KeyError, NoMethodError, EncodingError, OpenSSL::OpenSSLError
    raise Rejected, "Malformed transcript"
  end
end
