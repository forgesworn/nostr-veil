# A second reader for synthetic transcripts only. Its trusted input is the
# fixture, including its election and witness plan. No network or JS runtime.
require_relative "reader"
path = ARGV.fetch(0, File.join(__dir__, "example.json"))
original = File.read(path)
reader = TallyReader.new
expected = { "turnout" => 3, "ayes" => 2, "noes" => 1 }
raise "Unexpected result" unless reader.verify(JSON.parse(original)) == expected
controls = [
  ->(v) { v["election"]["question"] += "?" },
  ->(v) { v["ballots"].pop },
  ->(v) { v["ballots"][2] = v["ballots"][0] },
  ->(v) { v["ballots"][0]["responses"][1] = "01" * 32 },
  ->(v) { v["ballots"][0]["proof"][1] = "01" * 32 },
  ->(v) { v["receipts"][1]["receivedAt"] += 1 },
  ->(v) { v["plan"]["appealsUntil"] += 1 },
  ->(v) { v["seals"][1] = v["seals"][0] },
  ->(v) { v["shares"].pop },
  ->(v) { v["shares"][1]["factor"] = v["shares"][0]["factor"] },
  ->(v) { v["result"]["ayes"] = 3 },
  ->(v) { v["election"]["extra"] = 1 },
  ->(v) { v["election"]["trustees"][0]["extra"] = 1 },
  ->(v) { v["ballots"][0]["extra"] = 1 },
  ->(v) { v["receipts"][0]["extra"] = 1 },
  ->(v) { v["seals"][0]["extra"] = 1 },
  ->(v) { v["shares"][0]["extra"] = 1 },
  ->(v) { v["ballots"][0]["image"].upcase! },
  ->(v) { v["ballots"][1]["image"] = v["ballots"][0]["image"].upcase },
  ->(v) { v["election"]["voters"][0].upcase! }
]
controls.each_with_index do |change, index|
  record = JSON.parse(original)
  change.call(record)
  begin
    reader.verify(record)
  rescue TallyReader::Rejected
    next
  end
  raise "Accepted change #{index + 1}"
end
begin
  reader.verify(JSON.parse(original), now: 29)
  raise "Accepted close before the appeal deadline"
rescue TallyReader::Rejected
end
puts JSON.generate(expected.merge("rejected" => controls.size + 1, "runtime" => RUBY_VERSION, "library" => OpenSSL::OPENSSL_VERSION))
