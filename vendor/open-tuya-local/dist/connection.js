import { randomBytes } from "node:crypto";
import { createConnection } from "node:net";
import { TuyaError } from "@open-tuya/core";
import { COMMANDS } from "./protocol/commands.js";
import { decodeMessages, encodeMessage } from "./protocol/message.js";
import { buildSessionKeyFinish, deriveV34SessionKey, deriveV35SessionKey, parseSessionKeyResponse, } from "./protocol/sessionKey.js";
// Source: A device listens on TCP port 6668 in
// https://github.com/codetheweb/tuyapi/commit/ae63c2b9009ff2bc333e755b523977c9a6ec287f
// and https://github.com/clach04/python-tuya/commit/25d8b0846d9ca8857c99f9ff4c93a11fe64b9674.
const DEFAULT_PORT = 6668;
const CONNECT_TIMEOUT_IN_MS = 5000;
const SESSION_KEY_TIMEOUT_IN_MS = 10_000;
// Source: A device closes a connection that carries nothing for 30 s: Tuya's
// firmware sets HEART_BEAT_TIMEOUT to 30 and closes the session past it, in
// https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L42
// and https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L246-L248,
// and tinytuya sends a heartbeat for the same reason, in
// https://github.com/jasonacox/tinytuya/commit/bf1eac1494b7a25a817f5a322228914ba5fb69c3.
const HEARTBEAT_INTERVAL_IN_MS = 10_000;
const MAX_UNANSWERED_HEARTBEATS = 2;
const LOCAL_KEY_LENGTH = 16;
const NONCE_LENGTH = 16;
const IV_LENGTH = 12;
const FIRST_SEQUENCE_NUMBER = 1;
/** Opens a TCP connection to a device and, on 3.4 and 3.5, agrees a session
 * key with it. It rejects with a `TuyaError` with code `CONNECTION_FAILED`
 * when no connection opens within 5 s, and `SESSION_KEY_NEGOTIATION_FAILED`
 * when the device does not agree a session key within 10 s. It throws a
 * `RangeError` for a local key that is not 16 bytes. */
export async function openConnection(options) {
    const localKey = Buffer.from(options.localKey);
    if (localKey.length !== LOCAL_KEY_LENGTH) {
        throw new RangeError(`The local key is ${localKey.length} bytes, not ${LOCAL_KEY_LENGTH}`);
    }
    const socket = await connect(options.host, options.port ?? DEFAULT_PORT, options.localAddress);
    if (options.version !== "3.4" && options.version !== "3.5") {
        return new TuyaConnection(socket, options, localKey, FIRST_SEQUENCE_NUMBER);
    }
    const sessionKey = await negotiateSessionKey(socket, options.version, localKey);
    return new TuyaConnection(socket, options, sessionKey, FIRST_SEQUENCE_NUMBER + 2);
}
// Source: The client numbers its frames from one counter that the session key
// negotiation shares, in
// https://github.com/jasonacox/tinytuya/commit/d0ee0be3d0034bb9d8848dde6054d68d1102bf8b,
// https://github.com/iRayanKhan/homebridge-tuya/commit/ea1d903fb467dd8c296326db130630308113167a
// and https://github.com/adrianjagielak/homebridge-tuya-plus/commit/e316a912e5d24d6ad302768d26d5182ed2acef86.
// Source: A 3.5 device numbers its frames from a counter of its own, seeded at
// random, and ignores the request's number, in
// https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L164,
// https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L477
// and https://github.com/jasonacox/tinytuya/commit/a2486e834cefeec85da7fb012136d9235acc50b3,
// where a device below 3.5 answers with the request's number, so the client
// matches no reply to its request by sequence number.
/** An open TCP connection to one device. Open one with `openConnection`.
 * `await using` closes it at the end of its scope. */
export class TuyaConnection {
    socket;
    options;
    key;
    sequenceNumber;
    buffered = Buffer.alloc(0);
    unansweredHeartbeats = 0;
    closed = false;
    socketError;
    heartbeat;
    released;
    constructor(socket, options, key, sequenceNumber) {
        this.socket = socket;
        this.options = options;
        this.key = key;
        this.sequenceNumber = sequenceNumber;
        this.released = new Promise((resolve) => socket.once("close", () => resolve()));
        socket.on("data", (chunk) => this.receive(chunk));
        socket.on("error", (error) => {
            this.socketError = error;
        });
        socket.on("close", () => this.end(new TuyaError("CONNECTION_LOST", "The connection to the device closed", {
            cause: this.socketError,
        })));
        socket.resume();
        this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_INTERVAL_IN_MS);
    }
    /** Encrypts `plaintext` and sends it as `command`. On `CONTROL` and
     * `CONTROL_NEW` the version header goes in front, holding `fields`, which
     * default to zeros. It resolves once the bytes are written, not when the
     * device answers. It rejects with a `TuyaError` with code `CONNECTION_LOST`
     * once the connection is closed. */
    async send(command, plaintext, fields) {
        if (this.closed) {
            throw new TuyaError("CONNECTION_LOST", "The connection is closed");
        }
        const bytes = encodeMessage(this.options.version, {
            sequenceNumber: this.nextSequenceNumber(),
            command,
            payload: plaintext,
        }, this.key, randomBytes(IV_LENGTH), fields);
        await new Promise((resolve, reject) => this.socket.write(bytes, (error) => error
            ? reject(new TuyaError("CONNECTION_LOST", "The frame was not sent", {
                cause: error,
            }))
            : resolve()));
    }
    /** Closes the connection, calling `onClose` with no error, and resolves
     * once the socket is released. */
    async close() {
        this.end();
        await this.released;
    }
    async [Symbol.asyncDispose]() {
        await this.close();
    }
    receive(chunk) {
        const decoded = decodeMessages(this.options.version, Buffer.concat([this.buffered, chunk]), this.key);
        this.buffered = decoded.remainder;
        for (const error of decoded.errors) {
            this.options.onDroppedFrame(error);
        }
        for (const frame of decoded.frames) {
            if (frame.command === COMMANDS.HEART_BEAT) {
                this.unansweredHeartbeats = 0;
            }
            else {
                this.options.onFrame(frame);
            }
            if (this.closed) {
                return;
            }
        }
        if (decoded.malformed) {
            this.end(new TuyaError("CONNECTION_LOST", "The device sent bytes that are not a frame", { cause: decoded.malformed }));
        }
    }
    // Source: A heartbeat carries an empty payload, in
    // https://github.com/codetheweb/tuyapi/commit/dab81737a350b3f1b8ea85252cc48f472a651e2d,
    // https://github.com/iRayanKhan/homebridge-tuya/commit/ea1d903fb467dd8c296326db130630308113167a
    // and https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L967-L974.
    // Each version's encoder sends an empty payload as no bytes, where tuyapi
    // and homebridge-tuya encrypt it to a block of padding: see
    // DESIGN.md#protocol-33 and DESIGN.md#protocol-34-and-35.
    // Source: A device answers HEART_BEAT with an empty HEART_BEAT in
    // https://github.com/jasonacox/tinytuya/commit/dd3ad7f091a26784b53ac37a5ba896be670f346b.
    beat() {
        if (this.unansweredHeartbeats === MAX_UNANSWERED_HEARTBEATS) {
            this.end(new TuyaError("CONNECTION_LOST", `The device answered none of the last ${MAX_UNANSWERED_HEARTBEATS} heartbeats`));
            return;
        }
        this.unansweredHeartbeats += 1;
        // A write that fails closes the socket, and the close reports it.
        this.send(COMMANDS.HEART_BEAT, Buffer.alloc(0)).catch(() => { });
    }
    nextSequenceNumber() {
        const sequenceNumber = this.sequenceNumber;
        this.sequenceNumber = (sequenceNumber + 1) >>> 0;
        return sequenceNumber;
    }
    end(error) {
        if (this.closed) {
            return;
        }
        this.closed = true;
        clearInterval(this.heartbeat);
        this.socket.destroy();
        this.options.onClose(error);
    }
}
function connect(host, port, localAddress) {
    return new Promise((resolve, reject) => {
        // Each frame is a small request whose reply is awaited, so Nagle's
        // algorithm would only hold it back.
        const socket = createConnection({ host, port, localAddress, noDelay: true });
        const timeout = setTimeout(() => socket.destroy(new TuyaError("CONNECTION_FAILED", `No connection to ${host}:${port} opened within ${CONNECT_TIMEOUT_IN_MS} ms`)), CONNECT_TIMEOUT_IN_MS);
        const onError = (error) => {
            clearTimeout(timeout);
            reject(error instanceof TuyaError
                ? error
                : new TuyaError("CONNECTION_FAILED", `No connection to ${host}:${port} opened`, { cause: error }));
        };
        socket.once("error", onError);
        socket.once("connect", () => {
            clearTimeout(timeout);
            socket.off("error", onError);
            resolve(socket);
        });
    });
}
// Source: The client sends SESS_KEY_NEG_FINISH and switches to the session key
// at once, as the device sends no reply to it, in
// https://github.com/jasonacox/tinytuya/commit/d0ee0be3d0034bb9d8848dde6054d68d1102bf8b
// and https://github.com/codetheweb/tuyapi/commit/c2b5e48e805699969827affbfc11e893aeef701e.
// Source: Tuya's 3.5 firmware sets a session faulty, which closes it, on a
// SESS_KEY_NEG_FINISH whose HMAC is wrong, and closes it once three frames
// outside the negotiation arrive before a session key, in
// https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L761-L773,
// https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L43
// and https://github.com/tuya/TuyaOpen/blob/cd3b764643ba2b3f797dec8b4629b083cc081da1/src/tuya_cloud_service/lan/tuya_lan.c#L936-L958;
// a 3.4 or 3.5 device drops the connection on a plain DP_QUERY sent before any
// key, in
// https://github.com/jasonacox/tinytuya/commit/a474c756c1d310ce452d71a7e1f3f52adff80e64.
function negotiateSessionKey(socket, version, localKey) {
    const localNonce = randomBytes(NONCE_LENGTH);
    return new Promise((resolve, reject) => {
        let buffered = Buffer.alloc(0);
        let socketError;
        const settle = () => {
            clearTimeout(timeout);
            socket.off("data", onData);
            socket.off("error", onError);
            socket.off("close", onClose);
        };
        const fail = (error) => {
            settle();
            socket.destroy();
            reject(error);
        };
        const failWith = (message, cause) => fail(new TuyaError("SESSION_KEY_NEGOTIATION_FAILED", `${message}: check the local key and the protocol version`, { cause }));
        const timeout = setTimeout(() => failWith(`The device did not answer the session key negotiation within ${SESSION_KEY_TIMEOUT_IN_MS} ms`), SESSION_KEY_TIMEOUT_IN_MS);
        const onError = (error) => {
            socketError = error;
        };
        const onClose = () => failWith("The device closed the connection during the session key negotiation", socketError);
        const onData = (chunk) => {
            const decoded = decodeMessages(version, Buffer.concat([buffered, chunk]), localKey);
            if (decoded.malformed) {
                failWith("The device sent bytes that are not a frame", decoded.malformed);
                return;
            }
            buffered = decoded.remainder;
            const [dropped] = decoded.errors;
            if (dropped) {
                failWith("The device's reply is not sealed under the local key", dropped);
                return;
            }
            const reply = decoded.frames.find((frame) => frame.command === COMMANDS.SESS_KEY_NEG_RESP);
            if (!reply) {
                return;
            }
            let remoteNonce;
            try {
                remoteNonce = parseSessionKeyResponse(reply.payload, localNonce, localKey);
            }
            catch (error) {
                fail(error);
                return;
            }
            socket.write(encodeMessage(version, {
                sequenceNumber: FIRST_SEQUENCE_NUMBER + 1,
                command: COMMANDS.SESS_KEY_NEG_FINISH,
                payload: buildSessionKeyFinish(remoteNonce, localKey),
            }, localKey, randomBytes(IV_LENGTH)));
            settle();
            // Paused, the socket holds what the device sends next until the
            // connection takes over reading it.
            socket.pause();
            const derive = version === "3.4" ? deriveV34SessionKey : deriveV35SessionKey;
            resolve(derive(localNonce, remoteNonce, localKey));
        };
        socket.on("data", onData);
        socket.on("error", onError);
        socket.on("close", onClose);
        socket.write(encodeMessage(version, {
            sequenceNumber: FIRST_SEQUENCE_NUMBER,
            command: COMMANDS.SESS_KEY_NEG_START,
            payload: localNonce,
        }, localKey, randomBytes(IV_LENGTH)));
    });
}
//# sourceMappingURL=connection.js.map