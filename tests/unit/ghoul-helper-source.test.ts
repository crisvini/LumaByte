import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Ghoul HID helper source', () => {
  it('uses only the approved Output transfer and bounded overlapped Input path', () => {
    const source = readFileSync(resolve(process.cwd(), 'native/ghoul-hid/main.cpp'), 'utf8');
    expect(source).toMatch(/\bHidD_SetOutputReport\s*\(/);
    expect(source).toMatch(/\bReadFile\s*\(/);
    expect(source).toMatch(/\bCancelIoEx\s*\(/);
    expect(source).toContain('FILE_FLAG_OVERLAPPED');
    expect(source).not.toMatch(/\b(?:HidD_GetOutputReport|HidD_GetInputReport|HidD_GetFeature|WriteFile|DeviceIoControl)\s*\(/);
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
    expect(source).toContain('report[3]');
    expect(source).toContain('CancelIoEx(handle_, &overlapped)');
  });

  it('keeps the helper outside the static web root and the RGB engine out of production startup', () => {
    const buildScript = readFileSync(resolve(process.cwd(), 'scripts/build-ghoul-hid.ps1'), 'utf8');
    const serverStartup = readFileSync(resolve(process.cwd(), 'src/server/index.ts'), 'utf8');
    expect(buildScript).toContain("'dist\\native\\ghoul-hid'");
    expect(buildScript).toContain("'dist\\web'");
    expect(serverStartup).not.toMatch(/PeripheralManager|WindowsHidTransport/);
  });
});
