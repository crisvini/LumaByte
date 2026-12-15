# Phase 0 and 1 execution record

Updated: 2026-12-15. No physical capability or offline operation has yet been demonstrated.

## Environment and credentials

- Windows PowerShell 5.1; portable Node 24.24.0 in `%LOCALAPPDATA%\LumaByte\tools`, SHA-256 checked against the release manifest. The existing Node and global PATH were not changed.
- Physical Ethernet: `192.168.68.72/22`, mask `255.255.252.0`; authorized subnet `192.168.68.0/22`. Hyper-V interfaces and Windows Firewall remain enabled.
- Both DPAPI CurrentUser blobs were decrypted under the current account and checked to contain 16 bytes, without displaying them. The credential store was also tested with fictional keys, including rotation and ACL checks. Readability and length do not by themselves prove that the keys match the devices.
- Device IDs and product IDs supplied by the owner are stored outside the repository in `%LOCALAPPDATA%\LumaByte\poc-devices.json`; no Local Keys are stored there.
- `@open-tuya/local` 0.2.2 declares Node >=22.12 and Tuya 3.1–3.5. Its author reports limited testing with real devices. The client automatically reads on connection; null-write reads are disabled. A 3.1 read alone does not prove the key.
- Discovery binds UDP sockets for 6666, 6667 and 7000 to the Ethernet IPv4 address, sends only to that subnet's broadcast, listens for 20 seconds and closes sockets. Device ID, source IP, announced IP, subnet and product identity are checked. Product conflicts are reported and are not automatically accepted. A self-broadcast test was received on the Ethernet-bound socket.

## Observations by device

Both candidates were read locally with their respective DPAPI credentials on 2026-12-15. Their announced Device IDs exactly matched the owner's supplied IDs and the reported address matched the sender. The Product IDs supplied from the portal do not match the product keys in their LAN advertisements. Treat the LAN associations as provisional despite successful reads; the reason for that difference has not been established. The routes and versions were placed in the local configuration as observed candidates for the read, not as product-identity confirmation. No writes were sent.

| Alias | Observed private IP | Announced / read protocol | Result | Firmware |
| --- | --- | --- | --- | --- |
| `bulb-1` LED BULB W5K | `192.168.68.69` | 3.5 | Session negotiation and LAN DP read succeeded; product identifier mismatch | Unknown |
| `bulb-2` Luminaria A60 | `192.168.68.66` | 3.3 | LAN DP read succeeded; product identifier mismatch | Unknown |

For `bulb-2`, the advertised product key is `keyj979nf3q3theh`, different from the owner-supplied cloud Product ID. No assumption is made that the two fields must always be identical or that this mismatch is harmless. The cloud model and firmware remain to be checked.

### DP observations and tentative mapping

The following values are a snapshot, not necessarily the current state. The function names are hypotheses based on the [Tuya lighting DP documentation](https://developer.tuya.com/en/docs/iot/product-function-definition?id=K9s9rhj576ypf); the individual model, permissions, ranges and physical effects still need verification. `colour` on bulb-1 and `white` on bulb-2 were observed literally.

| DP | Tuya reference hypothesis | bulb-1 observed | bulb-2 observed |
| --- | --- | --- | --- |
| 20 | power | boolean `true` | boolean `true` |
| 21 | mode | string `colour` | string `white` |
| 22 | white brightness | number `10` | number `1000` |
| 23 | color temperature | number `0` | number `0` |
| 24 | color data, possibly HSV | string `00e103e803e8` | string `00e303e803e8` |
| 25 | scene data | string present | string present |
| 26 | countdown | number `0` | number `0` |
| 34 | unknown | boolean `true` | not present in this read |

Presence of a DP does not prove writability or support for a particular physical feature. The standard documentation is a reference, not a per-device schema. Do not write DP 25, 26, 34 or use null-write discovery without an independently confirmed purpose and explicit procedure.

## Prepared physical validation sequence — not yet executed

Before any write, resolve the product-identity discrepancy sufficiently to identify the target; obtain the per-device model/schema and firmware where available. Display the alias and IP, obtain explicit terminal confirmation for the affected unit and read a fresh state snapshot. Abort if the snapshot is incomplete or required DPs and ranges are not established. Keep a restoration plan and the current session alive.

1. **Power, one unit:** after explicit authorization, toggle the confirmed power DP to the opposite value, ask the owner to observe, read back, restore the original value, and read back again. Record failures and any inability to restore.
2. **RGB and brightness:** once writable DP format and supported bounds are confirmed, separately test two distinguishable colors and two supported levels, including minimum versus off; ask for each physical observation and restore the original mode and values.
3. **White and CCT:** verify native white, brightness, warm and cool only where supported; treat the scale as relative unless calibrated evidence establishes Kelvin.
4. **External change:** request an owner-controlled change in Smart Life and record event versus polling and client coexistence. Restore the initial state when possible.
5. **Offline:** owner isolates internet while preserving LAN and DHCP, closes apps, and confirms the setup; open a new session, read, perform a separately authorized reversible action, reread and restore connectivity.
6. **Collective and failure:** only with both authenticated and mapped, test parallel action with independent results; later take one unit out of service and confirm the other. The owner must authorize the physical changes.
7. **Recovery:** test CLI restart, network loss and IP change without replaying prior commands; verify identity and reread.

The `validate` CLI command remains unimplemented and intentionally sends no commands. No test in the matrix has passed yet. Fase 0 remains open for the per-device model and firmware; Fase 1 remains open for physical, offline and recovery evidence. Do not proceed to Fase 2 until the approved gate is met.
