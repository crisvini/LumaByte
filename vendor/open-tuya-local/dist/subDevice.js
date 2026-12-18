import { TuyaError } from "@open-tuya/core";
/** A device behind a gateway, reached over the gateway's connection. Create
 * one with `LocalTuyaClient.createClient`. Closing it leaves the gateway's
 * connection open: closing the gateway's client closes it. */
export class SubDeviceTuyaClient {
    transport;
    listeners = new Set();
    unsubscribe;
    closed = false;
    constructor(transport) {
        this.transport = transport;
        this.unsubscribe = transport.subscribe((dataPoints) => {
            for (const listener of this.listeners) {
                listener(dataPoints);
            }
        });
    }
    /** Whether the gateway is connected and does not report the device
     * offline. A gateway that never answers the online query, as some 3.3
     * gateways do not, leaves its devices connected while it is. */
    get connected() {
        return !this.closed && this.transport.connected();
    }
    /** It rejects as `LocalTuyaClient.readDataPoints` does. A gateway answers
     * "json obj data unvalid" for a device it cannot read now, such as one
     * asleep or offline, or every device until each is written once after the
     * gateway restarts. */
    async readDataPoints() {
        this.ensureOpen();
        return this.transport.read();
    }
    /** It rejects as `LocalTuyaClient.writeDataPoints` does. */
    async writeDataPoints(dataPoints) {
        this.ensureOpen();
        await this.transport.write(dataPoints);
    }
    onDataPoints(listener) {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }
    async close() {
        this.closed = true;
        this.unsubscribe();
    }
    async [Symbol.asyncDispose]() {
        await this.close();
    }
    ensureOpen() {
        if (this.closed) {
            throw new TuyaError("CONNECTION_LOST", "The client is closed");
        }
    }
}
//# sourceMappingURL=subDevice.js.map