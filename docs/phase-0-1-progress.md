# Phase 0 and 1 execution record

Updated: 2026-12-15. Individual and parallel power tests were physically observed; offline operation remains unverified.

## Environment and credentials

- Windows PowerShell 5.1; portable Node 24.24.0 in `%LOCALAPPDATA%\LumaByte\tools`, SHA-256 checked against the release manifest. The existing Node and global PATH were not changed.
- Physical Ethernet: `192.168.68.72/22`, mask `255.255.252.0`; authorized subnet `192.168.68.0/22`. Hyper-V interfaces and Windows Firewall remain enabled.
- Both DPAPI CurrentUser blobs were decrypted under the current account and checked to contain 16 bytes, without displaying them. The credential store was also tested with fictional keys, including rotation and ACL checks. Readability and length do not by themselves prove that the keys match the devices.
- Device IDs and product IDs supplied by the owner are stored outside the repository in `%LOCALAPPDATA%\LumaByte\poc-devices.json`; no Local Keys are stored there.
- `@open-tuya/local` 0.2.2 declares Node >=22.12 and Tuya 3.1–3.5. Its author reports limited testing with real devices. The client automatically reads on connection; null-write reads are disabled. A 3.1 read alone does not prove the key.
- Discovery binds UDP sockets for 6666, 6667 and 7000 to the Ethernet IPv4 address, sends only to that subnet's broadcast, listens for 20 seconds and closes sockets. Device ID, source IP, announced IP, subnet and product identity are checked. Product conflicts are reported and are not automatically accepted. A self-broadcast test was received on the Ethernet-bound socket.

## Observations by device

Both candidates were read locally with their respective DPAPI credentials on 2026-12-15. Their announced Device IDs exactly matched the owner's supplied IDs and the reported address matched the sender. The Product IDs supplied from the portal do not match the product keys in their LAN advertisements. The later Smart Life changes confirmed the physical associations; the reason for the product-field difference remains unknown. The routes and versions were placed in the local configuration as observed candidates for the read, not as product-identity confirmation. The later authorized physical tests and their results are recorded below.

| Alias | Observed private IP | Announced / read protocol | Result | Firmware |
| --- | --- | --- | --- | --- |
| `bulb-1` LED BULB W5K | `192.168.68.69` | 3.5 | Session negotiation and LAN DP read succeeded; product identifier mismatch | Unknown |
| `bulb-2` Luminaria A60 | `192.168.68.66` | 3.3 | LAN DP read succeeded; product identifier mismatch | Unknown |

For `bulb-2`, the advertised product key is `keyj979nf3q3theh`, different from the owner-supplied cloud Product ID. No assumption is made that the two fields must always be identical or that this mismatch is harmless. The owner subsequently supplied the official cloud models; firmware remains unknown.

### DP observations and tentative mapping

The following values are a snapshot, not necessarily the current state. Function names are confirmed by the owner-supplied official cloud models; physical observations and LAN write results are recorded below. `colour` on bulb-1 and `white` on bulb-2 were observed literally.

| DP | Tuya reference hypothesis | bulb-1 observed | bulb-2 observed |
| --- | --- | --- | --- |
| 20 | power | boolean `true` | boolean `true` |
| 21 | mode | string `colour` | string `white` |
| 22 | white brightness | number `10` | number `1000` |
| 23 | color temperature | number `0` | number `0` |
| 24 | color data, possibly HSV | string `00e103e803e8` | string `00e303e803e8` |
| 25 | scene data | string present | string present |
| 26 | countdown | number `0` | number `0` |
| 34 | do_not_disturb (declared by bulb-1 model) | boolean `true` | not declared by bulb-2 model |

Presence of a DP does not prove writability or support for a particular physical feature. The standard documentation is a reference, not a per-device schema. Do not write DP 25, 26, 34 or use null-write discovery without an independently confirmed purpose and explicit procedure.

## Physical validation sequence

Before any write, resolve the product-identity discrepancy sufficiently to identify the target; obtain the per-device model/schema and firmware where available. Display the alias and IP, obtain explicit terminal confirmation for the affected unit and read a fresh state snapshot. Abort if the snapshot is incomplete or required DPs and ranges are not established. Keep a restoration plan and the current session alive.

1. **Power, one unit:** after explicit authorization, toggle the confirmed power DP to the opposite value, ask the owner to observe, read back, restore the original value, and read back again. Record failures and any inability to restore.
2. **RGB and brightness:** once writable DP format and supported bounds are confirmed, separately test two distinguishable colors and two supported levels, including minimum versus off; ask for each physical observation and restore the original mode and values.
3. **White and CCT:** verify native white, brightness, warm and cool only where supported; treat the scale as relative unless calibrated evidence establishes Kelvin.
4. **External change:** request an owner-controlled change in Smart Life and record event versus polling and client coexistence. Restore the initial state when possible.
5. **Offline:** owner isolates internet while preserving LAN and DHCP, closes apps, and confirms the setup; open a new session, read, perform a separately authorized reversible action, reread and restore connectivity.
6. **Collective and failure:** only with both authenticated and mapped, test parallel action with independent results; later take one unit out of service and confirm the other. The owner must authorize the physical changes.
7. **Recovery:** test CLI restart, network loss and IP change without replaying prior commands; verify identity and reread.

The `validate` CLI now performs individual tests with operator observations and attempts to restore the initial DPs. Offline operation remains pending at the owner request. Firmware remains unknown without blocking the basic functions; Phase 1 remains open for offline evidence. Do not proceed to Fase 2 until the approved gate is met.

## Official model evidence supplied by the owner

The owner obtained the following using Tuya Query Things Data Model and confirmed that each cloud Product ID came from Query Device Details `result.product_id`. `bulb-1` has model ID `eyjjmo`; `bulb-2` has model ID `0000010eze`. Firmware is still unknown. The declared DPs are not proof of actual physical behavior or LAN writability.

| DP | Code | Cloud access | Type and declaration |
| --- | --- | --- | --- |
| 20 | switch_led | rw | bool |
| 21 | work_mode | rw | enum white, colour, scene, music |
| 22 | bright_value | rw | value 10–1000, step 1, scale 0; bulb-1 model explicitly describes white brightness |
| 23 | temp_value | rw | value 0–1000, step 1, scale 0 |
| 24 | colour_data | rw | string, maximum length 255; bulb-1 model describes color, saturation and color brightness |
| 25 | scene_data | rw | string, maximum length 255 |
| 26 | countdown | rw | value 0–86400 seconds, step 1, scale 0 |
| 27 | music_data | wr | string, maximum length 255 |
| 28 | control_data | bulb-1 wr; bulb-2 rw | string, maximum length 255 |

Only bulb-1 declares: DP 29 `debug_data` (wr string, 255); 30 `rhythm_mode`, 31 `sleep_mode`, 32 `wakeup_mode`, 33 `power_memory` (rw raw, 255); 34 `do_not_disturb` (rw bool); 35 `switch_gradient` and 82 `candle_mode_data` (rw raw, 128); 209 `cycle_timing` and 210 `random_timing` (rw raw, 255). The model of bulb-2 does not declare those points. None of these declarations establishes physical support. DPs 25–35, 82, 209 and 210 are outside the authorized write scope.

### Product identifier investigation

The [official cloud API](https://developer.tuya.com/en/docs/cloud/3829469013?id=Kcp2l2v9wma0m) calls the field `product_id`. The LAN implementation decodes a different field named `productKey` from a UDP advertisement, and does not prove that it equals the cloud field. An independent implementer reports examples where the two differ ([implementation and examples](https://github.com/swack-tools/tuya-re)); this supports tracking the fields separately, but does not establish the cause or prove these particular devices' relationship. The local configuration now calls them `cloudProductId` and `observedProductKey`; an independently confirmed `lanProductKey` may be used for discovery matching. Unverified or changed LAN identifiers do not become accepted automatically. Device ID and source IP checks and successful reads remain evidence, not a resolution of the discrepancy. Physical writes are enabled for the owner-authorized test session after confirming the previously observed LAN identity.

### Color and temperature evidence

[Tuya's lighting reference](https://developer.tuya.com/en/docs/iot/product-function-definition?id=K9s9rhj576ypf) documents a 12-hex-digit DP24 encoding: four digits each for hue (0–360), saturation (0–1000) and HSV value (0–1000). The observed bulb-1 string `00e103e803e8` decodes to (225, 1000, 1000); bulb-2 `00e303e803e8` decodes to (227, 1000, 1000). These are compatible with the reference, but physical effects and acceptance of writes remain untested; maxlen 255 does not define the actual encoding.

Both models declare temperature 0–1000, step 1; both LAN snapshots reported 0. The standard documentation describes a relative range between warm and cool, but does not establish either device's endpoint direction or calibrated Kelvin values. Determine both endpoints through separately authorized physical observations; record relative direction and do not label values as Kelvin without calibration evidence.

A reversible individual-test executor was first exercised against an in-memory simulated client. It requires an identity gate and authorization callback, limits writes to DPs 20–24, rereads after writes, and attempts restoration on failures. It is connected to the CLI and has been exercised on both physical devices. Interrupt handling has been simulated but not physically interrupted; offline procedures remain pending.

## Physical results — 2026-12-15

- Smart Life identity: the owner turned each unit off individually. The matching LAN DP20 changed to false; the other lamp's power remained true. On bulb-1, DP34 also changed as a device consequence; no DP34 write was issued.
- Both units: owner observed off/on, red, green, blue, reduced blue brightness, native white at high brightness, and minimum white brightness distinct from off. Each requested state was read back through `@open-tuya/local` 0.2.2. DP23 endpoint 0 looked warm and 1000 looked cool for both; Kelvin values are not established. Firmware remains unknown.
- Bulb-1 restoration initially reported failure. A fresh independent LAN read confirmed the initial DP20–24 snapshot, including its original color and mode. A subsequent code change treats the final readback as the evidence of restoration even if an intermediate write timed out; the cause of the transient failure was not established.
- Bulb-2: CLI confirmed restoration of its initial DP20–24 snapshot.
- Parallel off: the owner observed both lamps turn off, both DP20 readbacks were false, and the previous power values were independently restored and read back.
- Partial failure: owner removed power from bulb-2; the parallel command failed for bulb-2 while bulb-1 turned off and was physically observed. Bulb-1 was restored. After bulb-2 was re-powered, the first LAN read was rejected; a subsequent new session read the original DP20–24 state. No previous command was replayed.
- Offline: owner declined the internet-disconnection test for now. The backend gate remains closed until a physical LAN action and readback succeed without internet.
