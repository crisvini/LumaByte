import { type DataPointId, type DataPoints, type TuyaClient } from "@open-tuya/core";
import { type ConnectionListeners, type OpenConnectionOptions, type TuyaConnection } from "./connection.js";
import type { TuyaDiscovery } from "./discovery/discovery.js";
import { SubDeviceTuyaClient } from "./subDevice.js";
export interface CreateLocalTuyaClientOptions extends Omit<OpenConnectionOptions, keyof ConnectionListeners> {
    /** The device's ID, as the Tuya cloud gives it. */
    deviceId: string;
    /** A discovery the caller keeps open, to follow the device to a new
     * address: after a failed connect or a lost connection, the client tries
     * the address the discovery last heard the device at. Defaults to none:
     * the client keeps `host`. */
    discovery?: TuyaDiscovery;
    /** The data points to read by writing null to each, in place of a read the
     * device refuses: every 3.2 device that answers a read with an error, and
     * some 3.3 ones, which answer "json obj data unvalid". A device reports the
     * ones it has, and ignores the rest. On 3.2 and 3.3 alone.
     *
     * A null write changes some devices: a camera reset its settings and
     * formatted its memory card. List only data points that hold a state, never
     * one that acts, and only for a device that refuses a read. Defaults to
     * none: the client reads with a query. */
    readByWritingNull?: readonly DataPointId[];
}
/** Connects to a device on the LAN, and keeps connecting: see
 * `LocalTuyaClient`. It throws a `TypeError` for `readByWritingNull` on
 * another version than 3.2 or 3.3, or empty. */
export declare function createLocalTuyaClient(options: CreateLocalTuyaClientOptions): LocalTuyaClient;
/** What a `LocalTuyaClient` reaches its device with, as
 * `CreateLocalTuyaClientOptions` describes each. */
export type LocalTuyaClientOptions = Pick<CreateLocalTuyaClientOptions, "version" | "deviceId" | "host" | "discovery" | "readByWritingNull">;
/** A device on the LAN. It connects when created, reads the device's data
 * points once connected and hands them to the `onDataPoints` listeners, and
 * reconnects after a loss: 5 s later, doubling to 60 s. A request fails at
 * once while the client waits to reconnect, with the error that ended the last
 * connection.
 *
 * It connects first to `host`. After a failed connect or a lost connection,
 * it tries the address its `discovery` last heard the device at, unless that
 * is the address that just failed, and otherwise the last address it
 * connected to. While connected it stays where it is, whatever discovery
 * hears. */
export declare class LocalTuyaClient implements TuyaClient {
    private readonly connect;
    private connection;
    private connectionOpen;
    private lastError;
    private pending;
    private queue;
    private readonly listeners;
    private readonly subDeviceListeners;
    private readonly offline;
    private statusTimer;
    private reconnectDelayInMs;
    private reconnectTimer;
    private connectedHost;
    private failedHost;
    private closed;
    private serialNumber;
    private readonly sourceId;
    private readonly version;
    private readonly deviceId;
    private readonly discovery;
    private readonly nullRead;
    constructor(connect: (host: string, listeners: ConnectionListeners) => Promise<TuyaConnection>, options: LocalTuyaClientOptions);
    get connected(): boolean;
    /** It rejects with a `TuyaError` with code `REQUEST_REJECTED` when the
     * device answers with an error, such as "json obj data unvalid" from a
     * device with nothing to report yet, and `REQUEST_TIMED_OUT` when it does
     * not answer within 5 s. With `readByWritingNull`, it resolves with the
     * first STATUS the device sends, once the device has acked the write too.
     * The STATUS also goes to the `onDataPoints` listeners. It times out when
     * the device has none of the data points. */
    readDataPoints(): Promise<DataPoints>;
    /** It resolves on the device's ack, and rejects with a `TuyaError` with
     * code `REQUEST_REJECTED` when the ack carries an error, and
     * `REQUEST_TIMED_OUT` when no ack comes within 5 s. */
    writeDataPoints(dataPoints: DataPoints): Promise<void>;
    /** Calls `listener` with the data points the device reports, as
     * `TuyaClient.onDataPoints` does. A gateway's report for a device behind it
     * goes to that device's client instead. */
    onDataPoints(listener: (dataPoints: DataPoints) => void): () => void;
    /** A client for the device behind this gateway with `nodeId`, reached over
     * this client's connection, under its local key. It reads the device once
     * connected, and after each reconnect. While a device behind it is open,
     * it asks the gateway every 30 s which are online. It throws a `TypeError`
     * on 3.1 and 3.2, as no source shows how a gateway of either reaches the
     * devices behind it. */
    createClient(nodeId: string): SubDeviceTuyaClient;
    close(): Promise<void>;
    [Symbol.asyncDispose](): Promise<void>;
    private open;
    private lose;
    private nextHost;
    private unsubscribe;
    private gatewayVersion;
    private readSubDevice;
    private writeSubDevice;
    private querySubDeviceStatus;
    private request;
    private send;
    private receive;
    private report;
}
//# sourceMappingURL=client.d.ts.map