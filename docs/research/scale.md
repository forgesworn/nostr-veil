# Participation at scale

**What can a reader afford to check?** The [browser experiment](../../examples/research/scale.ts) verifies 2,048 individual BIP-340 signatures, then tries losing a packet, repeating a packet, substituting a signature, changing the round and running out of work allowance. Every failure withholds the whole count.

Each key is disposable and public in its round. Anyone who can associate a key with a guest can see whether the guest participated. Prefer [anonymous sharded counts](../use-case-pages/sharded-counts.md) when the group is small enough and that association matters. A single [private admission proof](./roster.md) is a different operation from counting a crowd.

## Reproduce the comparison

From the repo root with Node 24 and the root dependencies installed, run the following.

```sh
npm run build
npm test -- test/experiments/scale.test.ts
node --import tsx --input-type=module -e "import { compare } from './examples/research/scale/compare.ts'; console.table(compare())"
```

The [comparison](../../examples/research/scale/compare.ts) uses seven participating keys out of twelve for the three small counts. The sharded example repeats one ballot and credits it once. Each timing excludes generation, module loading and network transit. The 2,048-key test uses a [shared synthetic fixture](../../examples/research/scale/fixture.json). Repeating a verification measures a second call with the same inputs. It does not simulate another meeting.

An independent reader uses Python and libsecp256k1. Install its dependency inside an isolated environment. This runs only on the local fixture.

```sh
python3 -m venv node_modules/.verify-count
node_modules/.verify-count/bin/python -m pip install --only-binary=:all: coincurve==21.0.0
node_modules/.verify-count/bin/python examples/research/scale/verify.py
```

Expect both readers to count **2,048**. The [Python reader](../../examples/research/scale/verify.py) repeats the count and refuses five changes including an interrupted delivery. For a new round the [generator](../../examples/research/scale/generate.ts) creates fresh example keys. All comparisons use synthetic data only.

## Read the result

The round has a fresh random 32-byte identifier. Before opening, agree the SHA-256 digest of the sorted, unique roster and the exact number of places. Each guest signs a domain-separated message binding that identifier, roster digest and key. A row is the public key and signature, or a public key and JSON null for an abstention. Split the canonical rows into ordered packets of 32. At close agree the digest of the ordered packet hashes through an independent channel.

The [reader](../../examples/research/scale/check.ts) requires those agreed values and a local work budget before counting. A transport should enforce 8,192 bytes per packet before buffering. The reader accepts at most 4,096 places and 128 packets. One missing or extra packet, duplicate key, unknown key, invalid key, non-canonical encoding, signature from another round, mismatched digest or insufficient budget results in no count. Never obtain both the decision policy and its evidence from an untrusted sender. The fixture contains both for reproducibility.

| Record | Payload in bytes | Largest packet in bytes |
| --- | ---: | ---: |
| One LSAG count for seven of twelve | 12,709 | 12,709 |
| Two sharded LSAG events with one repeat | 15,758 | 7,879 |
| Seven signatures and five abstentions | 1,771 | 1,771 |
| One private admission, 2,048 eligible | 971 | 971 |
| Full turnout, 2,048 round keys | 409,664 | 6,401 |

Sizes exclude the policy and framing. The LSAG rows include signed events, and the private admission row measures the proof JSON alone. A 2,048-key LSAG roster exceeds the default 1,000-key limit and its public keys alone exceed 8 KiB. Splitting the signatures into more events repeats that roster. The compact participation count is a separate private exchange and creates no NIP-85 metric.

The compact count cannot detect an organiser recording a real signer as absent before the final digest is agreed. Check inclusion independently and allow an appeal. Reusing keys across rounds links activity. One signature proves control of one enrolled key. It says nothing about unique people, attendance duration, a confidential answer or an independently operated deployment.

## Android measurements

On 13 December 2026 we ran one local comparison per handset in a low-priority ARM64 Node.js Mobile 18.20.4 process. These are first and repeat calls in milliseconds. The runner bundled the compiled library and the experiment with esbuild and expanded a Unicode property expression with regexpu for the mobile runtime. Neither phone needed to open a browser or contact a service.

| Check | Samsung SM-A326B | Pixel 10 Pro XL |
| --- | ---: | ---: |
| One LSAG count | 2,863 / 2,265 | 2,849 / 2,842 |
| Sharded LSAG | 5,201 / 5,211 | 6,269 / 6,176 |
| Seven round signatures | 38 / 37 | 61 / 54 |
| One roster admission | 301 / 157 | 476 / 207 |
| 2,048 round signatures | 9,906 / 9,785 | 16,603 / 17,469 |

Peak resident memory for the entire process was 71 MiB on the Samsung and about 85 MiB on the Pixel. Both were charging and had other work open. Battery readings held at 84% and 95% respectively, so this run cannot quantify energy per check. A field trial still needs an unplugged battery measurement, real transport and repeated observations on the intended client. The desktop Python reader independently counted the same 2,048 signatures.

## A count without a visible roster

Nine members of a separate 2,048-place group ask for a written recap. Select **Hide the roster** under **Large groups** to check their proofs locally. The [sample](../../examples/research/scale/anonymous.json) contains the two stewards’ public keys, a signed group commitment, the agreed question, an independently pinned closing digest for the exercise and two packets. There is no list of member keys. Anyone can replay the evidence. Each proof exposes a code that links repeat attempts in the same group and round.

The [reader](../../examples/research/scale/anonymous.ts) checks one affirmative statement. It accepts a fixed roster of up to 4,096 places. The group and a fresh round identifier define the scope. The message binds the roster digest, approving keys, round and exact words. Agree these in advance and never reuse a round identifier. The proving exercise calls `reserveCountOpening` with a map of agreed statements before generating any proof. It refuses a new question or roster for a reserved group and round. The map is in memory. An actual holder would have to persist it across sessions and devices before releasing a proof. The reader alone cannot prevent reuse. At close, agree the hash of the ordered packet hashes independently. The fixtures put both pins and packets together for testing only. Proofs are sorted by the decimal text of the one-use code, eight per packet except the last. Each must have the correct root, message, scope and a strictly increasing code. The reader rejects missing packets, malformed or repeated proofs, oversized packets, a changed question and insufficient budget. A second proof created by the same holder has different proof points but the same code.

These are confirmations of an agreed statement. They give no negative count, evidence of non-participation or protection against an organiser leaving out a contribution before agreeing the close. In particular, the opening and closing times are terms approved by the stewards. The proof supplies no independent clock. Full turnout itself reveals that every eligible place participated.

### Reproduce the measurements

Use Node 24 with the root dependencies and the optional [prover](./roster.md) installed. Choose a new file for each full run. It contains only synthetic evidence. The full run generates new secrets and proofs, cross-checks every proof with snarkjs and Noble, verifies the entire count and tries a repeated holder. Expect the bytes and timings to vary.

```sh
npm --prefix examples/research/roster run sample
npm test -- test/experiments/anonymous-count.test.ts
mkdir -p release/dist/private-participation
file=release/dist/private-participation/new-count.json
node --import tsx examples/research/roster/crowd.ts full "$file"
hash=$(shasum -a 256 "$file" | cut -d ' ' -f 1)
node --import tsx examples/research/scale/replay.ts "$file" "$hash"
```

On 13 December 2026 all 2,048 synthetic holders confirmed one statement. Generation and cross-checking took 488 seconds on the development host. The [full replay](../../examples/research/scale/replay.ts) used **256 packets, 1,993,689 payload bytes and 7,804 bytes at most per packet**. The two phones used the same file, SHA-256 `73b168cbcdc133569c9b1e5a0250187699fba267996ea7a5bee6e112b2b6a775`. Each ran the replay bundled with esbuild in a low-priority ARM64 Node.js Mobile 18.20.4 process. Each refused a missing packet, a repeated packet under a replacement digest and a budget of 2,047 checks.

| Device | First full read | Second full read | Process peak |
| --- | ---: | ---: | ---: |
| Development host | 40.7 s | — | 924 MiB including generation |
| Samsung SM-A326B | 236.2 s | 255.1 s | 86 MiB |
| Pixel 10 Pro XL | 360.1 s | 378.4 s | 117 MiB |

A reader on either handset needed several minutes. Use the small sample for an interactive comparison. The tests excluded proof delivery and ran on charging phones with other work open. Energy use, browser performance for a full private count, production admission capacity and behaviour under network interruption remain unmeasured.
