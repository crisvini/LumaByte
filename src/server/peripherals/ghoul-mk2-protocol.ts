import type { GhoulMk2RainbowFrame } from './ghoul-mk2-rainbow.js';

export interface GhoulMk2Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export type GhoulMk2ProtocolErrorCode =
  | 'invalid-rgb'
  | 'unsupported-rgb'
  | 'invalid-report'
  | 'invalid-reply'
  | 'reply-mismatch'
  | 'device-rejected';

export class GhoulMk2ProtocolError extends Error {
  readonly code: GhoulMk2ProtocolErrorCode;

  constructor(code: GhoulMk2ProtocolErrorCode) {
    super(code);
    this.name = 'GhoulMk2ProtocolError';
    this.code = code;
  }
}

export const GHOUL_MK2_RGB_CAPABILITY_PROFILE = Object.freeze({
  name: 'ghoul-mk2-temporary-nonblack-full-byte-range',
  enabled: true,
  supportedRange: Object.freeze({ minimum: 0, maximum: 255, blackSupported: false }),
  qualifiedSampleColors: Object.freeze([
    '#FF0000', '#00FF00', '#0000FF', '#4080C0', '#FFFFFF', '#010000', '#000100', '#000001',
  ]),
  capturedTransportColors: Object.freeze(['#FE0000', '#00FE00', '#0000FE']),
  visuallyObservedColors: Object.freeze([
    '#FF0000', '#00FF00', '#0000FF', '#4080C0', '#FFFFFF', '#010000', '#000100', '#000001',
  ]),
  continuousTransmissionEnabled: true,
});

export const GHOUL_MK2_FRAME_SHA256 =
  'a4030f59140896514d04fb9af01ff5726dace6744d3805c8163fde3cf3bfbc66';

export const GHOUL_MK2_CAPTURED_REPORT_CHECKSUMS = Object.freeze([
  0x1324, 0x135c, 0x109a, 0x11d0, 0x1208, 0x0f45, 0x1171,
]);

const REPORT_ID = 0x04;
const RGB_COMMAND = 0x12;
const REPORT_BYTES = 64;
const REPORT_HEADER_BYTES = 8;
const REPORT_PAYLOAD_BYTES = 56;
const RGB_SLOT_COUNT = 128;
const RGB_CHANNEL_BYTES = 3;
const RGB_PAYLOAD_BYTES = RGB_SLOT_COUNT * RGB_CHANNEL_BYTES;
const REPORT_COUNT = 7;
const FINAL_PAYLOAD_BYTES = 48;
const FINAL_PADDING_BYTES = 8;

// Bit zero is slot zero. This mask is decoded from the reviewed WholeRed capture.
const CAPTURED_ACTIVE_SLOT_MASK = Uint8Array.from([
  0xff, 0xff, 0xff, 0xff, 0xff, 0x7f, 0x7f, 0x7f,
  0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0x7f, 0xff, 0xff,
]);

export function parseGhoulMk2HexRgb(value: unknown): GhoulMk2Rgb {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) {
    throw new GhoulMk2ProtocolError('invalid-rgb');
  }
  return validateGhoulMk2Rgb({
    r: Number.parseInt(value.slice(1, 3), 16),
    g: Number.parseInt(value.slice(3, 5), 16),
    b: Number.parseInt(value.slice(5, 7), 16),
  });
}

export function validateGhoulMk2Rgb(value: unknown): GhoulMk2Rgb {
  const rgb = normalizeGhoulMk2Rgb(value);
  if (rgb.r === 0 && rgb.g === 0 && rgb.b === 0) {
    throw new GhoulMk2ProtocolError('unsupported-rgb');
  }
  return rgb;
}

export function normalizeGhoulMk2Rgb(value: unknown): GhoulMk2Rgb {
  if (!value || typeof value !== 'object') throw new GhoulMk2ProtocolError('invalid-rgb');
  const candidate = value as Partial<GhoulMk2Rgb>;
  if (![candidate.r, candidate.g, candidate.b].every(channel =>
    typeof channel === 'number' && Number.isInteger(channel) && channel >= 0 && channel <= 0xff)) {
    throw new GhoulMk2ProtocolError('invalid-rgb');
  }

  return Object.freeze({ r: candidate.r!, g: candidate.g!, b: candidate.b! });
}

export function formatGhoulMk2Rgb(rgb: GhoulMk2Rgb): string {
  return `#${hexByte(rgb.r)}${hexByte(rgb.g)}${hexByte(rgb.b)}`;
}

export function buildGhoulMk2RgbFrame(value: unknown, rainbow?: GhoulMk2RainbowFrame): {
  readonly requestedRgb: GhoulMk2Rgb;
  readonly encodedRgb: GhoulMk2Rgb;
  readonly bytes: Uint8Array;
  readonly reports: readonly Uint8Array[];
} {
  const rgb = validateGhoulMk2Rgb(value);
  const payload = new Uint8Array(RGB_PAYLOAD_BYTES);

  for (let slot = 0; slot < RGB_SLOT_COUNT; slot += 1) {
    if ((CAPTURED_ACTIVE_SLOT_MASK[slot >>> 3]! & (1 << (slot & 7))) === 0) continue;
    const offset = slot * RGB_CHANNEL_BYTES;
    const color = rainbow ? validateGhoulMk2Rgb(rainbow.colorAt(slot)) : rgb;
    payload[offset] = color.r;
    payload[offset + 1] = color.g;
    payload[offset + 2] = color.b;
  }

  const reports: Uint8Array[] = [];
  for (let reportIndex = 0; reportIndex < REPORT_COUNT; reportIndex += 1) {
    const report = new Uint8Array(REPORT_BYTES);
    const payloadOffset = reportIndex * REPORT_PAYLOAD_BYTES;
    const payloadLength = reportIndex === REPORT_COUNT - 1
      ? FINAL_PAYLOAD_BYTES
      : REPORT_PAYLOAD_BYTES;
    const reportOffset = reportIndex * REPORT_PAYLOAD_BYTES;

    report[0] = REPORT_ID;
    report[3] = RGB_COMMAND;
    report[4] = payloadLength;
    report[5] = reportOffset & 0xff;
    report[6] = (reportOffset >>> 8) & 0xff;
    report[7] = 0;
    report.set(payload.subarray(payloadOffset, payloadOffset + payloadLength), REPORT_HEADER_BYTES);

    if (reportIndex === REPORT_COUNT - 1) {
      // The capture repeats the prior report's final eight payload bytes here.
      const previousReport = reports[reportIndex - 1]!;
      report.set(previousReport.subarray(REPORT_BYTES - FINAL_PADDING_BYTES), REPORT_BYTES - FINAL_PADDING_BYTES);
    }

    const checksum = ghoulMk2Checksum(report);
    report[1] = checksum & 0xff;
    report[2] = (checksum >>> 8) & 0xff;
    reports.push(report);
  }

  const bytes = new Uint8Array(REPORT_COUNT * REPORT_BYTES);
  reports.forEach((report, index) => bytes.set(report, index * REPORT_BYTES));

  return Object.freeze({
    requestedRgb: rgb,
    encodedRgb: rgb,
    bytes,
    reports: Object.freeze(reports),
  });
}

export interface GhoulMk2ReportHeader {
  readonly reportId: number;
  readonly checksum: number;
  readonly command: number;
  readonly payloadLength: number;
  readonly offset: number;
  readonly status: number;
}

export function parseGhoulMk2Reply(reply: Uint8Array): GhoulMk2ReportHeader {
  if (!(reply instanceof Uint8Array) || reply.byteLength !== REPORT_BYTES) {
    throw new GhoulMk2ProtocolError('invalid-reply');
  }
  if (reply[0] !== REPORT_ID || reply[3] !== RGB_COMMAND) {
    throw new GhoulMk2ProtocolError('invalid-reply');
  }

  return Object.freeze({
    reportId: reply[0]!,
    checksum: readUInt16LE(reply, 1),
    command: reply[3]!,
    payloadLength: reply[4]!,
    offset: readUInt16LE(reply, 5),
    status: reply[7]!,
  });
}

export function correlateGhoulMk2Reply(
  request: Uint8Array,
  reply: Uint8Array,
): GhoulMk2ReportHeader {
  validateGhoulMk2OutputReport(request);
  const parsedReply = parseGhoulMk2Reply(reply);
  const requestHeader = parseGhoulMk2Request(request);

  if (parsedReply.reportId !== requestHeader.reportId
      || parsedReply.command !== requestHeader.command
      || parsedReply.checksum !== requestHeader.checksum
      || parsedReply.payloadLength !== requestHeader.payloadLength
      || parsedReply.offset !== requestHeader.offset) {
    throw new GhoulMk2ProtocolError('reply-mismatch');
  }
  if (parsedReply.status !== 0) throw new GhoulMk2ProtocolError('device-rejected');
  return parsedReply;
}

export class GhoulMk2FrameReplyValidator {
  private nextOffset = 0;

  get complete(): boolean {
    return this.nextOffset === RGB_PAYLOAD_BYTES;
  }

  accept(request: Uint8Array, reply: Uint8Array): GhoulMk2ReportHeader {
    const requestHeader = validateGhoulMk2OutputReport(request);
    if (requestHeader.offset !== this.nextOffset) {
      throw new GhoulMk2ProtocolError('reply-mismatch');
    }
    const replyHeader = correlateGhoulMk2Reply(request, reply);
    this.nextOffset += requestHeader.payloadLength;
    return replyHeader;
  }
}

export function validateGhoulMk2OutputReport(report: Uint8Array): GhoulMk2ReportHeader {
  if (!(report instanceof Uint8Array) || report.byteLength !== REPORT_BYTES) {
    throw new GhoulMk2ProtocolError('invalid-report');
  }
  const header = parseGhoulMk2Request(report);
  const expectedPayloadLength = header.offset === (REPORT_COUNT - 1) * REPORT_PAYLOAD_BYTES
    ? FINAL_PAYLOAD_BYTES
    : REPORT_PAYLOAD_BYTES;
  if (header.payloadLength !== expectedPayloadLength
      || header.offset > (REPORT_COUNT - 1) * REPORT_PAYLOAD_BYTES
      || header.offset % REPORT_PAYLOAD_BYTES !== 0
      || report[7] !== 0
      || header.checksum !== ghoulMk2Checksum(report)) {
    throw new GhoulMk2ProtocolError('invalid-report');
  }
  return header;
}

export function ghoulMk2Checksum(report: Uint8Array): number {
  if (!(report instanceof Uint8Array) || report.byteLength !== REPORT_BYTES) {
    throw new GhoulMk2ProtocolError('invalid-report');
  }
  let sum = 0;
  for (let index = 3; index < REPORT_BYTES; index += 1) sum += report[index]!;
  return sum & 0xffff;
}

function parseGhoulMk2Request(report: Uint8Array): GhoulMk2ReportHeader {
  if (!(report instanceof Uint8Array) || report.byteLength !== REPORT_BYTES
      || report[0] !== REPORT_ID || report[3] !== RGB_COMMAND) {
    throw new GhoulMk2ProtocolError('invalid-report');
  }
  return Object.freeze({
    reportId: report[0]!,
    checksum: readUInt16LE(report, 1),
    command: report[3]!,
    payloadLength: report[4]!,
    offset: readUInt16LE(report, 5),
    status: report[7]!,
  });
}

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function hexByte(value: number): string {
  return value.toString(16).padStart(2, '0').toUpperCase();
}
