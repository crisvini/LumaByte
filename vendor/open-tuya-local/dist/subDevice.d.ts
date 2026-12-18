import { type DataPoints, type TuyaClient } from "@open-tuya/core";
/** What a client of a device behind a gateway reaches it through: the
 * gateway's client. */
export interface SubDeviceTransport {
    /** Whether the gateway is connected, and does not report the device
     * offline. */
    connected(): boolean;
    read(): Promise<DataPoints>;
    write(dataPoints: DataPoints): Promise<void>;
    /** Hands `listener` the data points the device reports. Returns a function
     * that removes it. */
    subscribe(listener: (dataPoints: DataPoints) => void): () => void;
}
/** A device behind a gateway, reached over the gateway's connection. Create
 * one with `LocalTuyaClient.createClient`. Closing it leaves the gateway's
 * connection open: closing the gateway's client closes it. */
export declare class SubDeviceTuyaClient implements TuyaClient {
    private readonly transport;
    private readonly listeners;
    private readonly unsubscribe;
    private closed;
    constructor(transport: SubDeviceTransport);
    /** Whether the gateway is connected and does not report the device
     * offline. A gateway that never answers the online query, as some 3.3
     * gateways do not, leaves its devices connected while it is. */
    get connected(): boolean;
    /** It rejects as `LocalTuyaClient.readDataPoints` does. A gateway answers
     * "json obj data unvalid" for a device it cannot read now, such as one
     * asleep or offline, or every device until each is written once after the
     * gateway restarts. */
    readDataPoints(): Promise<DataPoints>;
    /** It rejects as `LocalTuyaClient.writeDataPoints` does. */
    writeDataPoints(dataPoints: DataPoints): Promise<void>;
    onDataPoints(listener: (dataPoints: DataPoints) => void): () => void;
    close(): Promise<void>;
    [Symbol.asyncDispose](): Promise<void>;
    private ensureOpen;
}
//# sourceMappingURL=subDevice.d.ts.map