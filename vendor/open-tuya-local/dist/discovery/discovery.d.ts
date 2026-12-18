import { type Socket } from "node:dgram";
import { type DiscoveredTuyaDevice } from "./broadcast.js";
export interface DiscoverDevicesOptions {
    /** Called for each broadcast a device sends and each answer to a request,
     * so again for each device every few seconds. */
    onDevice?: (device: DiscoveredTuyaDevice) => void;
}
/** Where a request goes. */
export interface DiscoveryRequestTarget {
    /** The broadcast address of an interface's subnet. */
    address: string;
    port: number;
    /** The interface's own address, which a device answers to. */
    ip: string;
}
/** Listens for devices on the LAN, on UDP ports 6666, 6667 and 7000, and
 * asks 3.5 devices to answer every 6 s, as some answer only when asked. It
 * resolves once every port is bound, and rejects with a `TuyaError` with
 * code `DISCOVERY_FAILED` when one cannot be. */
export declare function discoverDevices(options?: DiscoverDevicesOptions): Promise<TuyaDiscovery>;
/** Binds a UDP socket to `port` on every interface, sharing the port with
 * other programs that listen on it. It rejects with a `TuyaError` with code
 * `DISCOVERY_FAILED` when a program holds the port without sharing it. */
export declare function bindSocket(port: number): Promise<Socket>;
/** Listens for devices on the LAN. Start one with `discoverDevices`.
 * `await using` closes it at the end of its scope. */
export declare class TuyaDiscovery implements AsyncDisposable {
    private readonly broadcastSockets;
    private readonly answerSocket;
    private readonly listRequestTargets;
    private readonly options;
    private readonly reports;
    private readonly requests;
    private closing;
    constructor(broadcastSockets: readonly Socket[], answerSocket: Socket, listRequestTargets: () => DiscoveryRequestTarget[], options?: DiscoverDevicesOptions);
    /** The latest report from each device heard, by `deviceId`. A device that
     * went away stays until another report replaces it. Pass the discovery to
     * `createLocalTuyaClient` to follow a device to a new address. */
    get devices(): ReadonlyMap<string, DiscoveredTuyaDevice>;
    /** Stops asking and listening, and resolves once every port is released. */
    close(): Promise<void>;
    [Symbol.asyncDispose](): Promise<void>;
    private receive;
    private request;
}
//# sourceMappingURL=discovery.d.ts.map