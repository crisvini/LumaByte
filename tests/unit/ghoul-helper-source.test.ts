import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Ghoul HID Stage 1 helper source', () => {
  it('contains no HID report read or write operation', () => {
    const source = readFileSync(resolve(process.cwd(), 'native/ghoul-hid/main.cpp'), 'utf8');
    expect(source).not.toMatch(/\b(?:HidD_SetOutputReport|HidD_GetOutputReport|HidD_GetInputReport|HidD_GetFeature|ReadFile|WriteFile|DeviceIoControl)\s*\(/);
  });

  it('pins descriptor validation to the reviewed vendor collection and report lengths', () => {
    const source = readFileSync(resolve(process.cwd(), 'native/ghoul-hid/main.cpp'), 'utf8');
    expect(source).toContain('kVendorId = 0x320F');
    expect(source).toContain('kProductId = 0x5078');
    expect(source).toContain('kUsbRevision = 0x0103');
    expect(source).toContain('kUsagePage = 0xFF1C');
    expect(source).toContain('kUsage = 0x0092');
    expect(source).toContain('kReportId = 0x04');
    expect(source).toContain('InputReportByteLength == kReportBytes');
    expect(source).toContain('OutputReportByteLength == kReportBytes');
    expect(source).toContain('FeatureReportByteLength == 0');
    expect(source).toContain('validateDescriptor(handle_) != DescriptorResult::kSupported');
    expect(source).toContain('normalizedPath.find(L"MI_01&COL04")');
  });
});
