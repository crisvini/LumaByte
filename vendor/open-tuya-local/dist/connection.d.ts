import { type Socket } from "node:net";
import { type ProtocolVersion, TuyaError } from "@open-tuya/core";
import type { ReceivedTuyaFrame } from "./protocol/frame.js";
import type { VersionHeaderFields } from "./protocol/versionHeader.js";
export interface OpenConnectionOptions extends ConnectionListeners {
    host: string;
    localAddress?: string;
    /** Defaults to 6668. */
    port?: number;
    version: ProtocolVersion;
    /** The 16 characters the Tuya cloud gives as the device's local key. */
    localKey: string;
}
export interface ConnectionListeners {
    /** Called with every frame the device sends but a heartbeat reply, its
     * payload decrypted and its version header removed. */
    onFrame: (frame: ReceivedTuyaFrame) => void;
    /** Called for a frame left unread: its CRC, HMAC or tag is wrong, or its
     * payload does not decrypt. The connection stays open. */
    onDroppedFrame: (error: TuyaError) => void;
    /** Called once when the connection closes, with no error after `close`.
     * Never called when `openConnection` rejects. */
    onClose: (error?: TuyaError) => void;
}
/** Opens a TCP connection to a device and, on 3.4 and 3.5, agrees a session
 * key with it. It rejects with a `TuyaError` with code `CONNECTION_FAILED`
 * when no connection opens within 5 s, and `SESSION_KEY_NEGOTIATION_FAILED`
 * when the device does not agree a session key within 10 s. It throws a
 * `RangeError` for a local key that is not 16 bytes. */
export declare function openConnection(options: OpenConnectionOptions): Promise<TuyaConnection>;
/** An open TCP connection to one device. Open one with `openConnection`.
 * `await using` closes it at the end of its scope. */
export declare class TuyaConnection implements AsyncDisposable {
    private readonly socket;
    private readonly options;
    private readonly key;
    private sequenceNumber;
    private buffered;
    private unansweredHeartbeats;
    private closed;
    private socketError;
    private readonly heartbeat;
    private readonly released;
    constructor(socket: Socket, options: OpenConnectionOptions, key: Buffer, sequenceNumber: number);
    /** Encrypts `plaintext` and sends it as `command`. On `CONTROL` and
     * `CONTROL_NEW` the version header goes in front, holding `fields`, which
     * default to zeros. It resolves once the bytes are written, not when the
     * device answers. It rejects with a `TuyaError` with code `CONNECTION_LOST`
     * once the connection is closed. */
    send(command: number, plaintext: Uint8Array, fields?: VersionHeaderFields): Promise<void>;
    /** Closes the connection, calling `onClose` with no error, and resolves
     * once the socket is released. */
    close(): Promise<void>;
    [Symbol.asyncDispose](): Promise<void>;
    private receive;
    private beat;
    private nextSequenceNumber;
    private end;
}
//# sourceMappingURL=connection.d.ts.map