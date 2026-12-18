import { createCipheriv, createDecipheriv } from "node:crypto";
import { TuyaError } from "@open-tuya/core";
export function encryptAesEcb(plaintext, key) {
    const cipher = createCipheriv("aes-128-ecb", key, null);
    return Buffer.concat([cipher.update(plaintext), cipher.final()]);
}
export function decryptAesEcb(ciphertext, key) {
    const decipher = createDecipheriv("aes-128-ecb", key, null);
    try {
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    catch (error) {
        throw new TuyaError("DECRYPTION_FAILED", "A payload did not decrypt: check the local key, the session key and the protocol version", { cause: error });
    }
}
//# sourceMappingURL=aesEcb.js.map