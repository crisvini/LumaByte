/** Builds the request that asks each 3.5 device in reach to answer with its
 * broadcast, sent to `ip`. `ip` is the address of the sender's interface the
 * request leaves by: see DESIGN.md#discovery. `iv` is the 12 bytes GCM
 * takes, which must differ for every request. */
export declare function encodeDiscoveryRequest(ip: string, iv: Uint8Array): Buffer;
//# sourceMappingURL=request.d.ts.map