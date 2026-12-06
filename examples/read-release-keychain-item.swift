import Darwin
import Foundation
import Security

guard CommandLine.arguments.count == 3, isatty(STDOUT_FILENO) == 0 else {
    exit(2)
}

let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: CommandLine.arguments[1],
    kSecAttrAccount as String: CommandLine.arguments[2],
    kSecMatchLimit as String: kSecMatchLimitOne,
    kSecReturnData as String: true,
]
var result: CFTypeRef?
let status = SecItemCopyMatching(query as CFDictionary, &result)
guard status == errSecSuccess, let key = result as? Data, key.count == 32 else {
    exit(3)
}

FileHandle.standardOutput.write(key)
