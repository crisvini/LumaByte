import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildGhoulMk2RgbFrame,
  correlateGhoulMk2Reply,
  GHOUL_MK2_CAPTURED_REPORT_CHECKSUMS,
  GHOUL_MK2_FRAME_SHA256,
  GHOUL_MK2_RGB_CAPABILITY_PROFILE,
  formatGhoulMk2Rgb,
  GhoulMk2FrameReplyValidator,
  GhoulMk2ProtocolError,
  parseGhoulMk2HexRgb,
  parseGhoulMk2Reply,
  validateGhoulMk2OutputReport,
  validateGhoulMk2Rgb,
} from '../src/server/peripherals/ghoul-mk2-protocol.js';

const capturedOffsets = [0x000, 0x038, 0x070, 0x0a8, 0x0e0, 0x118, 0x150];
const capturedLengths = [56, 56, 56, 56, 56, 56, 48];
const capturedChecksums = [0x1324, 0x135c, 0x109a, 0x11d0, 0x1208, 0x0f45, 0x1171];

function createSuccessfulReply(request: Uint8Array): Uint8Array {
  const reply = request.slice();
  reply[7] = 0;
  return reply;
}

function expectProtocolError(operation: () => unknown, code?: string): void {
  try {
    operation();
    throw new Error('Expected a protocol error.');
  } catch (error) {
    expect(error).toBeInstanceOf(GhoulMk2ProtocolError);
    if (code) expect(error).toMatchObject({ code });
  }
}

describe('Ghoul MK2 RGB protocol', () => {
  it('accepts each RGB channel value from 0 through 255 with nonblack companion channels', () => {
    for (let value = 0; value <= 0xff; value += 1) {
      expect(validateGhoulMk2Rgb({ r: value, g: 1, b: 2 })).toEqual({ r: value, g: 1, b: 2 });
      expect(validateGhoulMk2Rgb({ r: 1, g: value, b: 2 })).toEqual({ r: 1, g: value, b: 2 });
      expect(validateGhoulMk2Rgb({ r: 1, g: 2, b: value })).toEqual({ r: 1, g: 2, b: value });
    }
    expectProtocolError(() => validateGhoulMk2Rgb({ r: 0, g: 0, b: 0 }), 'unsupported-rgb');
  });

  it.each([
    [{ r: 255, g: 0, b: 0 }, '#FF0000'],
    [{ r: 0, g: 255, b: 0 }, '#00FF00'],
    [{ r: 0, g: 0, b: 255 }, '#0000FF'],
    [{ r: 64, g: 128, b: 192 }, '#4080C0'],
    [{ r: 1, g: 2, b: 3 }, '#010203'],
    [{ r: 1, g: 0, b: 0 }, '#010000'],
    [{ r: 0, g: 1, b: 0 }, '#000100'],
    [{ r: 0, g: 0, b: 1 }, '#000001'],
  ] as const)('builds a checksum-valid whole-board frame for %s', (rgb, expectedHex) => {
    const frame = buildGhoulMk2RgbFrame(rgb);
    const referencePayload = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports.flatMap((report, index) =>
      [...report.subarray(8, 8 + capturedLengths[index]!)],
    );
    expect(frame.requestedRgb).toEqual(rgb);
    expect(formatGhoulMk2Rgb(frame.encodedRgb)).toBe(expectedHex);
    expect(frame.reports).toHaveLength(7);

    for (const report of frame.reports) expect(validateGhoulMk2OutputReport(report)).toBeDefined();

    const payload = frame.reports.flatMap((report, index) =>
      [...report.subarray(8, 8 + capturedLengths[index]!)],
    );
    expect(payload).toHaveLength(384);
    for (let slot = 0; slot < 128; slot += 1) {
      const actual = payload.slice(slot * 3, slot * 3 + 3);
      const reference = referencePayload.slice(slot * 3, slot * 3 + 3);
      const active = reference[0] === 254;
      expect(actual).toEqual(active ? [rgb.r, rgb.g, rgb.b] : [0, 0, 0]);
    }
  });

  it('reconstructs the captured seven-report FE red frame exactly', () => {
    const frame = buildGhoulMk2RgbFrame({ r: 0xfe, g: 0, b: 0 });

    expect(frame.reports).toHaveLength(7);
    expect(frame.bytes).toHaveLength(448);
    expect(createHash('sha256').update(frame.bytes).digest('hex')).toBe(GHOUL_MK2_FRAME_SHA256);
    expect(frame.requestedRgb).toEqual({ r: 0xfe, g: 0, b: 0 });
    expect(frame.encodedRgb).toEqual(frame.requestedRgb);

    const payload: number[] = [];
    frame.reports.forEach((report, index) => {
      expect(report).toHaveLength(64);
      expect(report[0]).toBe(0x04);
      expect(report[3]).toBe(0x12);
      expect(report[4]).toBe(capturedLengths[index]);
      expect(report[5]! | (report[6]! << 8)).toBe(capturedOffsets[index]);
      expect(report[7]).toBe(0);
      expect(report[1]! | (report[2]! << 8)).toBe(capturedChecksums[index]);
      expect(report[1]! | (report[2]! << 8)).toBe(GHOUL_MK2_CAPTURED_REPORT_CHECKSUMS[index]);

      let sum = 0;
      for (let offset = 3; offset < 64; offset += 1) sum += report[offset]!;
      expect(sum & 0xffff).toBe(capturedChecksums[index]);
      expect(validateGhoulMk2OutputReport(report)).toMatchObject({
        reportId: 0x04,
        command: 0x12,
        payloadLength: capturedLengths[index],
        offset: capturedOffsets[index],
      });
      for (let offset = 0; offset < capturedLengths[index]!; offset += 1) {
        payload.push(report[8 + offset]!);
      }
    });

    let activeSlots = 0;
    for (let slot = 0; slot < 128; slot += 1) {
      const triplet = payload.slice(slot * 3, slot * 3 + 3);
      if (triplet[0] === 0xfe) {
        activeSlots += 1;
        expect(triplet).toEqual([0xfe, 0, 0]);
      } else {
        expect(triplet).toEqual([0, 0, 0]);
      }
    }
    expect(activeSlots).toBe(119);
    expect(payload).toHaveLength(384);
    expect(frame.reports[6]!.subarray(56)).toEqual(frame.reports[5]!.subarray(56));
  });

  it('advertises the physically qualified nonblack byte range and keeps black unavailable', () => {
    expect(GHOUL_MK2_RGB_CAPABILITY_PROFILE).toMatchObject({
      enabled: true,
      supportedRange: { minimum: 0, maximum: 255, blackSupported: false },
      qualifiedSampleColors: ['#FF0000', '#00FF00', '#0000FF', '#4080C0', '#FFFFFF', '#010000', '#000100', '#000001'],
      capturedTransportColors: ['#FE0000', '#00FE00', '#0000FE'],
      visuallyObservedColors: ['#FF0000', '#00FF00', '#0000FF', '#4080C0', '#FFFFFF', '#010000', '#000100', '#000001'],
      continuousTransmissionEnabled: false,
    });
    expect(parseGhoulMk2HexRgb('#fe0000')).toEqual({ r: 0xfe, g: 0, b: 0 });
    expect(validateGhoulMk2Rgb({ r: 254, g: 0, b: 0 })).toEqual({ r: 254, g: 0, b: 0 });
    for (const sample of GHOUL_MK2_RGB_CAPABILITY_PROFILE.qualifiedSampleColors) {
      expect(() => parseGhoulMk2HexRgb(sample)).not.toThrow();
    }
    expectProtocolError(() => validateGhoulMk2Rgb({ r: 0, g: 0, b: 0 }), 'unsupported-rgb');
  });

  it('rejects malformed, fractional, out-of-range, and non-HEX RGB inputs', () => {
    for (const color of [
      null,
      {},
      { r: -1, g: 0, b: 0 },
      { r: 256, g: 0, b: 0 },
      { r: 254.5, g: 0, b: 0 },
      { r: '254', g: 0, b: 0 },
    ]) {
      expectProtocolError(() => validateGhoulMk2Rgb(color), 'invalid-rgb');
    }
    for (const hex of ['FE0000', '#FE00', '#GG0000', '#FE00000', 254]) {
      expectProtocolError(() => parseGhoulMk2HexRgb(hex), 'invalid-rgb');
    }
  });

  it('accepts a correlated successful reply for each request', () => {
    const frame = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 });
    const validator = new GhoulMk2FrameReplyValidator();

    for (const report of frame.reports) {
      expect(correlateGhoulMk2Reply(report, createSuccessfulReply(report)).status).toBe(0);
      validator.accept(report, createSuccessfulReply(report));
    }
    expect(validator.complete).toBe(true);
  });

  it.each([
    ['wrong report ID', (reply: Uint8Array) => { reply[0] = 0x05; }],
    ['wrong command', (reply: Uint8Array) => { reply[3] = 0x11; }],
    ['wrong request checksum', (reply: Uint8Array) => { reply[1] = reply[1]! ^ 0x01; }],
    ['wrong payload length', (reply: Uint8Array) => { reply[4] = reply[4]! - 1; }],
    ['wrong offset', (reply: Uint8Array) => { reply[5] = reply[5]! + 1; }],
    ['nonzero device status', (reply: Uint8Array) => { reply[7] = 0x01; }],
  ])('rejects a reply with %s', (_name, corrupt) => {
    const request = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!;
    const reply = createSuccessfulReply(request);
    corrupt(reply);
    expectProtocolError(() => correlateGhoulMk2Reply(request, reply));
  });

  it('rejects short, malformed, late, duplicate, and out-of-order replies', () => {
    const reports = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports;
    expectProtocolError(() => parseGhoulMk2Reply(new Uint8Array(63)), 'invalid-reply');
    expectProtocolError(() => correlateGhoulMk2Reply(reports[0]!, new Uint8Array(64)), 'invalid-reply');

    const lateReply = createSuccessfulReply(reports[0]!);
    expectProtocolError(() => correlateGhoulMk2Reply(reports[1]!, lateReply), 'reply-mismatch');

    const duplicateValidator = new GhoulMk2FrameReplyValidator();
    duplicateValidator.accept(reports[0]!, createSuccessfulReply(reports[0]!));
    expectProtocolError(
      () => duplicateValidator.accept(reports[0]!, createSuccessfulReply(reports[0]!)),
      'reply-mismatch',
    );

    const outOfOrderValidator = new GhoulMk2FrameReplyValidator();
    expectProtocolError(
      () => outOfOrderValidator.accept(reports[1]!, createSuccessfulReply(reports[1]!)),
      'reply-mismatch',
    );
  });

  it('rejects a corrupted request checksum before transport submission', () => {
    const report = buildGhoulMk2RgbFrame({ r: 254, g: 0, b: 0 }).reports[0]!.slice();
    report[1] = report[1]! ^ 0x01;
    expectProtocolError(() => validateGhoulMk2OutputReport(report), 'invalid-report');
  });
});
