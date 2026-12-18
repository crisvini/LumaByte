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

  it('keeps removal sticky per handle and gates each report submission', () => {
    const source = readFileSync(resolve(process.cwd(), 'native/ghoul-hid/main.cpp'), 'utf8');
    expect(source).toContain('#include "removal_lifecycle.h"');
    expect(source).toContain('lifecycle.tryBeginReportSubmission()');
    expect(source).toContain('lifecycle.finishReportSubmission()');
    expect(source).toContain('REPORT_NOT_SUBMITTED');
    expect(source).toContain('CM_Unregister_Notification(notification_) != CR_SUCCESS');
    expect(source).toContain('eventData->u.DeviceInstance.InstanceId');
    expect(source).not.toContain('removalObserved_.exchange(false)');
    expect(source).not.toContain('removalObserved_.store(false)');
  });

  it('keeps the helper outside the static web root and requires explicit peripheral mode for production startup', () => {
    const buildScript = readFileSync(resolve(process.cwd(), 'scripts/build-ghoul-hid.ps1'), 'utf8');
    const serverStartup = readFileSync(resolve(process.cwd(), 'src/server/index.ts'), 'utf8');
    expect(buildScript).toContain("'dist\\native\\ghoul-hid'");
    expect(buildScript).toContain("'dist\\web'");
    expect(serverStartup).toContain("peripheralMode !== 'disabled' && process.platform === 'win32'");
    expect(serverStartup).toContain('boundedRgbProfile');
    expect(serverStartup).toContain('configuration.peripheralMode');
  });
});
