#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0A00

#include <windows.h>
#include <bcrypt.h>
#include <cfgmgr32.h>
#include <hidsdi.h>
#include <hidpi.h>
#include <setupapi.h>
#include <sddl.h>

#include "removal_lifecycle.h"

#include <algorithm>
#include <array>
#include <charconv>
#include <cstddef>
#include <cstdint>
#include <cwctype>
#include <iostream>
#include <iterator>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#pragma comment(lib, "cfgmgr32.lib")
#pragma comment(lib, "hid.lib")
#pragma comment(lib, "setupapi.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "bcrypt.lib")

namespace {

constexpr std::uint16_t kVendorId = 0x320F;
constexpr std::uint16_t kProductId = 0x5078;
constexpr std::uint16_t kUsbRevision = 0x0103;
constexpr std::uint16_t kUsagePage = 0xFF1C;
constexpr std::uint16_t kUsage = 0x0092;
constexpr std::uint8_t kReportId = 0x04;
constexpr std::uint16_t kReportBytes = 64;
constexpr std::uint8_t kRgbCommand = 0x12;
constexpr std::size_t kReportHeaderBytes = 8;
constexpr std::size_t kReportPayloadBytes = 56;
constexpr std::size_t kFinalPayloadBytes = 48;
constexpr std::size_t kFinalPaddingBytes = 8;
constexpr std::uint16_t kLastFrameOffset = 0x0150;
constexpr std::size_t kMaxLineBytes = 256;
constexpr wchar_t kOwnerMutexName[] = L"Global\\LumaByte.GhoulMK2.320F5078.0103";

enum class DiscoveryKind {
  kSupported,
  kNone,
  kUnsupported,
  kAmbiguous,
  kAccessDenied,
  kIoError,
  kRevisionMismatch,
  kWrongInterface,
  kWrongUsagePage,
  kWrongUsage,
  kInvalidDescriptor,
};

enum class DescriptorResult {
  kSupported,
  kUnsupported,
  kRevisionMismatch,
  kWrongUsagePage,
  kWrongUsage,
  kInvalid,
};

struct Candidate {
  std::wstring path;
  std::wstring instanceId;
};

struct Discovery {
  DiscoveryKind kind = DiscoveryKind::kNone;
  Candidate candidate;
};

struct ConnectionNotificationContext {
  ghoul_hid::RemovalLifecycle lifecycle;
  std::wstring instanceId;
};

std::wstring upper(std::wstring value) {
  std::transform(value.begin(), value.end(), value.begin(), [](wchar_t character) {
    return static_cast<wchar_t>(std::towupper(character));
  });
  return value;
}

bool hasExpectedInterfaceId(HDEVINFO set, SP_DEVINFO_DATA& info) {
  DWORD type = 0;
  DWORD required = 0;
  SetupDiGetDeviceRegistryPropertyW(set, &info, SPDRP_HARDWAREID, &type, nullptr, 0, &required);
  if (required == 0 || required > 64 * 1024) return false;
  std::vector<BYTE> bytes(required);
  if (!SetupDiGetDeviceRegistryPropertyW(set, &info, SPDRP_HARDWAREID, &type,
                                         bytes.data(), required, &required)) {
    return false;
  }
  if (type != REG_MULTI_SZ) return false;
  const auto* ids = reinterpret_cast<const wchar_t*>(bytes.data());
  const std::size_t idCapacity = bytes.size() / sizeof(wchar_t);
  for (std::size_t offset = 0; offset < idCapacity && ids[offset] != L'\0';) {
    std::size_t end = offset;
    while (end < idCapacity && ids[end] != L'\0') ++end;
    if (end == idCapacity) return false;
    const std::wstring id(ids + offset, end - offset);
    const std::wstring normalized = upper(id);
    if (normalized.find(L"VID_320F") != std::wstring::npos
        && normalized.find(L"PID_5078") != std::wstring::npos
        && normalized.find(L"MI_01") != std::wstring::npos
        && normalized.find(L"COL04") != std::wstring::npos) {
      return true;
    }
    offset = end + 1;
  }
  return false;
}

bool readInstanceId(HDEVINFO set, SP_DEVINFO_DATA& info, std::wstring& instanceId) {
  DWORD required = 0;
  SetupDiGetDeviceInstanceIdW(set, &info, nullptr, 0, &required);
  if (required == 0 || required > MAX_DEVICE_ID_LEN) return false;
  std::vector<wchar_t> value(required);
  if (!SetupDiGetDeviceInstanceIdW(set, &info, value.data(), required, &required)) return false;
  instanceId.assign(value.data());
  return true;
}

bool collectReportIds(HIDP_REPORT_TYPE type, const HIDP_CAPS& caps,
                      PHIDP_PREPARSED_DATA preparsed, std::vector<UCHAR>& reportIds) {
  USHORT buttonCount = type == HidP_Input ? caps.NumberInputButtonCaps
      : type == HidP_Output ? caps.NumberOutputButtonCaps : caps.NumberFeatureButtonCaps;
  USHORT valueCount = type == HidP_Input ? caps.NumberInputValueCaps
      : type == HidP_Output ? caps.NumberOutputValueCaps : caps.NumberFeatureValueCaps;

  if (buttonCount > 1024 || valueCount > 1024) return false;
  if (buttonCount > 0) {
    std::vector<HIDP_BUTTON_CAPS> values(buttonCount);
    USHORT count = buttonCount;
    if (HidP_GetButtonCaps(type, values.data(), &count, preparsed) != HIDP_STATUS_SUCCESS) return false;
    for (USHORT index = 0; index < count; ++index) reportIds.push_back(values[index].ReportID);
  }
  if (valueCount > 0) {
    std::vector<HIDP_VALUE_CAPS> values(valueCount);
    USHORT count = valueCount;
    if (HidP_GetValueCaps(type, values.data(), &count, preparsed) != HIDP_STATUS_SUCCESS) return false;
    for (USHORT index = 0; index < count; ++index) reportIds.push_back(values[index].ReportID);
  }
  return true;
}

bool onlyExpectedReportId(const std::vector<UCHAR>& reportIds) {
  return !reportIds.empty()
      && std::all_of(reportIds.begin(), reportIds.end(), [](UCHAR id) { return id == kReportId; });
}

DescriptorResult validateDescriptor(HANDLE handle) {
  HIDD_ATTRIBUTES attributes{};
  attributes.Size = sizeof(attributes);
  if (!HidD_GetAttributes(handle, &attributes)
      || attributes.VendorID != kVendorId
      || attributes.ProductID != kProductId) {
    return DescriptorResult::kUnsupported;
  }
  if (attributes.VersionNumber != kUsbRevision) return DescriptorResult::kRevisionMismatch;

  PHIDP_PREPARSED_DATA preparsed = nullptr;
  if (!HidD_GetPreparsedData(handle, &preparsed) || preparsed == nullptr) return DescriptorResult::kInvalid;
  HIDP_CAPS caps{};
  const NTSTATUS status = HidP_GetCaps(preparsed, &caps);
  DescriptorResult result = DescriptorResult::kInvalid;
  if (status == HIDP_STATUS_SUCCESS && caps.UsagePage != kUsagePage) {
    result = DescriptorResult::kWrongUsagePage;
  } else if (status == HIDP_STATUS_SUCCESS && caps.Usage != kUsage) {
    result = DescriptorResult::kWrongUsage;
  } else if (status == HIDP_STATUS_SUCCESS
             && caps.InputReportByteLength == kReportBytes
             && caps.OutputReportByteLength == kReportBytes
             && caps.FeatureReportByteLength == 0
             && caps.NumberFeatureButtonCaps == 0
             && caps.NumberFeatureValueCaps == 0) {
    std::vector<UCHAR> inputIds;
    std::vector<UCHAR> outputIds;
    const bool valid = collectReportIds(HidP_Input, caps, preparsed, inputIds)
        && collectReportIds(HidP_Output, caps, preparsed, outputIds)
        && onlyExpectedReportId(inputIds)
        && onlyExpectedReportId(outputIds);
    if (valid) result = DescriptorResult::kSupported;
  }
  HidD_FreePreparsedData(preparsed);
  return result;
}

DescriptorResult openDescriptorOnly(const std::wstring& path, bool& accessDenied) {
  HANDLE handle = CreateFileW(path.c_str(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE,
                              nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (handle == INVALID_HANDLE_VALUE) {
    accessDenied = GetLastError() == ERROR_ACCESS_DENIED;
    return DescriptorResult::kInvalid;
  }
  const DescriptorResult result = validateDescriptor(handle);
  CloseHandle(handle);
  return result;
}

Discovery discoverCollection() {
  GUID hidGuid{};
  HidD_GetHidGuid(&hidGuid);
  HDEVINFO set = SetupDiGetClassDevsW(&hidGuid, nullptr, nullptr,
                                      DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
  if (set == INVALID_HANDLE_VALUE) return {DiscoveryKind::kIoError, {}};

  bool matchingHardwareSeen = false;
  bool accessDenied = false;
  bool revisionMismatch = false;
  bool wrongInterface = false;
  bool wrongUsagePage = false;
  bool wrongUsage = false;
  bool invalidDescriptor = false;
  std::vector<Candidate> candidates;
  std::size_t expectedInterfaceMatches = 0;
  for (DWORD index = 0;; ++index) {
    SP_DEVICE_INTERFACE_DATA interfaceData{};
    interfaceData.cbSize = sizeof(interfaceData);
    if (!SetupDiEnumDeviceInterfaces(set, nullptr, &hidGuid, index, &interfaceData)) {
      if (GetLastError() == ERROR_NO_MORE_ITEMS) break;
      SetupDiDestroyDeviceInfoList(set);
      return {DiscoveryKind::kIoError, {}};
    }

    DWORD required = 0;
    SP_DEVINFO_DATA info{};
    info.cbSize = sizeof(info);
    SetupDiGetDeviceInterfaceDetailW(set, &interfaceData, nullptr, 0, &required, &info);
    if (required == 0 || required > 64 * 1024) continue;
    std::vector<BYTE> detailBytes(required);
    auto* detail = reinterpret_cast<SP_DEVICE_INTERFACE_DETAIL_DATA_W*>(detailBytes.data());
    detail->cbSize = sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W);
    info.cbSize = sizeof(info);
    if (!SetupDiGetDeviceInterfaceDetailW(set, &interfaceData, detail, required, nullptr, &info)) continue;

    const std::wstring path(detail->DevicePath);
    const std::wstring normalizedPath = upper(path);
    if (normalizedPath.find(L"VID_320F") == std::wstring::npos
        || normalizedPath.find(L"PID_5078") == std::wstring::npos) {
      continue;
    }
    matchingHardwareSeen = true;
    if (normalizedPath.find(L"MI_01&COL04") == std::wstring::npos
        || !hasExpectedInterfaceId(set, info)) {
      wrongInterface = true;
      continue;
    }
    ++expectedInterfaceMatches;

    bool denied = false;
    const DescriptorResult descriptor = openDescriptorOnly(path, denied);
    accessDenied = accessDenied || denied;
    if (descriptor == DescriptorResult::kSupported) {
      Candidate candidate;
      candidate.path = path;
      if (readInstanceId(set, info, candidate.instanceId)) candidates.push_back(std::move(candidate));
    } else if (descriptor == DescriptorResult::kRevisionMismatch) {
      revisionMismatch = true;
    } else if (descriptor == DescriptorResult::kWrongUsagePage) {
      wrongUsagePage = true;
    } else if (descriptor == DescriptorResult::kWrongUsage) {
      wrongUsage = true;
    } else {
      invalidDescriptor = true;
    }
  }
  SetupDiDestroyDeviceInfoList(set);

  if (expectedInterfaceMatches > 1 || candidates.size() > 1) {
    return {DiscoveryKind::kAmbiguous, {}};
  }
  if (candidates.size() == 1) return {DiscoveryKind::kSupported, std::move(candidates.front())};
  if (accessDenied) return {DiscoveryKind::kAccessDenied, {}};
  if (revisionMismatch) return {DiscoveryKind::kRevisionMismatch, {}};
  if (wrongUsagePage) return {DiscoveryKind::kWrongUsagePage, {}};
  if (wrongUsage) return {DiscoveryKind::kWrongUsage, {}};
  if (invalidDescriptor) return {DiscoveryKind::kInvalidDescriptor, {}};
  if (wrongInterface) return {DiscoveryKind::kWrongInterface, {}};
  if (matchingHardwareSeen) return {DiscoveryKind::kUnsupported, {}};
  return {DiscoveryKind::kNone, {}};
}

bool sameCollectionPresent(const Candidate& expected) {
  GUID hidGuid{};
  HidD_GetHidGuid(&hidGuid);
  HDEVINFO set = SetupDiGetClassDevsW(&hidGuid, nullptr, nullptr,
                                      DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
  if (set == INVALID_HANDLE_VALUE) return false;

  std::size_t matchCount = 0;
  bool sameInstancePresent = false;
  for (DWORD index = 0;; ++index) {
    SP_DEVICE_INTERFACE_DATA interfaceData{};
    interfaceData.cbSize = sizeof(interfaceData);
    if (!SetupDiEnumDeviceInterfaces(set, nullptr, &hidGuid, index, &interfaceData)) {
      if (GetLastError() == ERROR_NO_MORE_ITEMS) break;
      SetupDiDestroyDeviceInfoList(set);
      return false;
    }

    DWORD required = 0;
    SP_DEVINFO_DATA info{};
    info.cbSize = sizeof(info);
    SetupDiGetDeviceInterfaceDetailW(set, &interfaceData, nullptr, 0, &required, &info);
    if (required == 0 || required > 64 * 1024) continue;
    std::vector<BYTE> detailBytes(required);
    auto* detail = reinterpret_cast<SP_DEVICE_INTERFACE_DETAIL_DATA_W*>(detailBytes.data());
    detail->cbSize = sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W);
    info.cbSize = sizeof(info);
    if (!SetupDiGetDeviceInterfaceDetailW(set, &interfaceData, detail, required, nullptr, &info)) continue;

    const std::wstring path(detail->DevicePath);
    const std::wstring normalizedPath = upper(path);
    if (normalizedPath.find(L"VID_320F") == std::wstring::npos
        || normalizedPath.find(L"PID_5078") == std::wstring::npos
        || normalizedPath.find(L"MI_01&COL04") == std::wstring::npos
        || !hasExpectedInterfaceId(set, info)) {
      continue;
    }
    ++matchCount;
    std::wstring instanceId;
    if (path == expected.path && readInstanceId(set, info, instanceId)
        && instanceId == expected.instanceId) {
      sameInstancePresent = true;
    }
  }
  SetupDiDestroyDeviceInfoList(set);
  return matchCount == 1 && sameInstancePresent;
}

std::wstring currentUserSid() {
  HANDLE token = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return {};
  DWORD required = 0;
  GetTokenInformation(token, TokenUser, nullptr, 0, &required);
  if (required == 0 || required > 64 * 1024) {
    CloseHandle(token);
    return {};
  }
  std::vector<BYTE> buffer(required);
  if (!GetTokenInformation(token, TokenUser, buffer.data(), required, &required)) {
    CloseHandle(token);
    return {};
  }
  CloseHandle(token);
  LPWSTR sidText = nullptr;
  const auto* user = reinterpret_cast<const TOKEN_USER*>(buffer.data());
  if (!ConvertSidToStringSidW(user->User.Sid, &sidText) || sidText == nullptr) return {};
  const std::wstring sid(sidText);
  LocalFree(sidText);
  return sid;
}

enum class OpenResult { kOpened, kBusy, kAccessDenied, kDisconnected, kUnsupported, kAmbiguous, kIoError };

class Helper final {
 public:
  ~Helper() {
    if (!closeOwned()) {
      // Keep callback storage alive until process exit if Windows could not
      // unregister the notification. The parent bounds helper lifetime.
      connectionContext_.release();
    }
  }

  DiscoveryKind discover() {
    const Discovery result = discoverCollection();
    if (result.kind == DiscoveryKind::kSupported) lastCandidate_ = result.candidate;
    else lastCandidate_.reset();
    return result.kind;
  }

  bool identityHmac(std::string_view encodedKey, std::string& digest) const {
    if (!lastCandidate_ || encodedKey.size() != 64) return false;
    std::array<UCHAR, 32> key{};
    auto nibble = [](char c, UCHAR& value) {
      if (c >= '0' && c <= '9') value = static_cast<UCHAR>(c - '0');
      else if (c >= 'A' && c <= 'F') value = static_cast<UCHAR>(c - 'A' + 10);
      else return false;
      return true;
    };
    for (std::size_t i = 0; i < key.size(); ++i) {
      UCHAR high = 0, low = 0;
      if (!nibble(encodedKey[i * 2], high) || !nibble(encodedKey[i * 2 + 1], low)) {
        SecureZeroMemory(key.data(), key.size());
        return false;
      }
      key[i] = static_cast<UCHAR>((high << 4) | low);
    }
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    BCRYPT_HASH_HANDLE hash = nullptr;
    std::array<UCHAR, 32> output{};
    const std::wstring identity = upper(lastCandidate_->instanceId);
    bool success = BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, BCRYPT_ALG_HANDLE_HMAC_FLAG) >= 0;
    if (success) success = BCryptCreateHash(algorithm, &hash, nullptr, 0, key.data(), static_cast<ULONG>(key.size()), 0) >= 0;
    if (success) success = BCryptHashData(hash, reinterpret_cast<PUCHAR>(const_cast<wchar_t*>(identity.data())), static_cast<ULONG>(identity.size() * sizeof(wchar_t)), 0) >= 0;
    if (success) success = BCryptFinishHash(hash, output.data(), static_cast<ULONG>(output.size()), 0) >= 0;
    if (hash) BCryptDestroyHash(hash);
    if (algorithm) BCryptCloseAlgorithmProvider(algorithm, 0);
    SecureZeroMemory(key.data(), key.size());
    if (!success) return false;
    constexpr char hex[] = "0123456789ABCDEF";
    digest.resize(output.size() * 2);
    for (std::size_t i = 0; i < output.size(); ++i) {
      digest[i * 2] = hex[output[i] >> 4];
      digest[i * 2 + 1] = hex[output[i] & 15];
    }
    return true;
  }

  OpenResult open() {
    if (cleanupFailed_) return OpenResult::kIoError;
    if (handle_ != INVALID_HANDLE_VALUE) {
      if (connectionContext_ && connectionContext_->lifecycle.available()) return OpenResult::kOpened;
      closeOwned();
      return OpenResult::kDisconnected;
    }
    if (notification_ != nullptr || connectionContext_) return OpenResult::kIoError;
    if (!lastCandidate_) return OpenResult::kDisconnected;

    const Discovery fresh = discoverCollection();
    if (fresh.kind == DiscoveryKind::kAmbiguous) return OpenResult::kAmbiguous;
    if (fresh.kind != DiscoveryKind::kSupported || fresh.candidate.path != lastCandidate_->path
        || fresh.candidate.instanceId != lastCandidate_->instanceId) {
      return fresh.kind == DiscoveryKind::kUnsupported ? OpenResult::kUnsupported
          : fresh.kind == DiscoveryKind::kAccessDenied ? OpenResult::kAccessDenied
          : fresh.kind == DiscoveryKind::kIoError ? OpenResult::kIoError
          : OpenResult::kDisconnected;
    }
    if (!acquireOwnerMutex()) return mutexAccessDenied_ ? OpenResult::kAccessDenied : OpenResult::kBusy;

    HANDLE opened = CreateFileW(fresh.candidate.path.c_str(), GENERIC_READ | GENERIC_WRITE,
                                FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
                                FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OVERLAPPED, nullptr);
    if (opened == INVALID_HANDLE_VALUE) {
      const DWORD error = GetLastError();
      releaseOwnerMutex();
      if (error == ERROR_ACCESS_DENIED) return OpenResult::kAccessDenied;
      if (error == ERROR_SHARING_VIOLATION) return OpenResult::kBusy;
      if (error == ERROR_DEVICE_NOT_CONNECTED || error == ERROR_FILE_NOT_FOUND
          || error == ERROR_PATH_NOT_FOUND) return OpenResult::kDisconnected;
      return OpenResult::kIoError;
    }
    if (validateDescriptor(opened) != DescriptorResult::kSupported) {
      CloseHandle(opened);
      releaseOwnerMutex();
      return OpenResult::kUnsupported;
    }

    handle_ = opened;
    openPath_ = fresh.candidate.path;
    openInstanceId_ = fresh.candidate.instanceId;
    if (!registerRemovalNotification()) {
      closeOwned();
      return OpenResult::kIoError;
    }
    if (!connectionContext_ || !connectionContext_->lifecycle.available()) {
      closeOwned();
      return OpenResult::kDisconnected;
    }
    return OpenResult::kOpened;
  }

  bool pollConnected() {
    if (handle_ == INVALID_HANDLE_VALUE || !connectionContext_
        || !connectionContext_->lifecycle.available()) {
      closeOwned();
      return false;
    }
    if (validateDescriptor(handle_) != DescriptorResult::kSupported) {
      closeOwned();
      return false;
    }
    if (!connectionContext_->lifecycle.available()) {
      closeOwned();
      return false;
    }
    const Candidate current{openPath_, openInstanceId_};
    if (!sameCollectionPresent(current)) {
      closeOwned();
      return false;
    }
    if (!connectionContext_->lifecycle.available()) {
      closeOwned();
      return false;
    }
    return true;
  }

  enum class ReportResult { kSuccess, kInvalid, kNotSubmittedDisconnected, kDisconnected, kTimeout, kIoError };

  ReportResult exchangeRgbReport(const std::array<UCHAR, kReportBytes>& request,
                                 DWORD timeoutMs,
                                 std::array<UCHAR, kReportBytes>& reply) {
    if (timeoutMs == 0 || timeoutMs > 200 || !validateRgbReport(request)) {
      return ReportResult::kInvalid;
    }
    if (handle_ == INVALID_HANDLE_VALUE || !pollConnected()) {
      return ReportResult::kNotSubmittedDisconnected;
    }
    const ULONGLONG startedAt = GetTickCount64();
    if (!connectionContext_ || !connectionContext_->lifecycle.tryBeginReportSubmission()) {
      closeOwned();
      return ReportResult::kNotSubmittedDisconnected;
    }

    const BOOL outputAccepted = HidD_SetOutputReport(
        handle_, const_cast<PUCHAR>(request.data()), kReportBytes);
    connectionContext_->lifecycle.finishReportSubmission();
    if (!outputAccepted) {
      return classifyIoError(GetLastError());
    }
    const ULONGLONG elapsed = GetTickCount64() - startedAt;
    if (elapsed >= timeoutMs) return ReportResult::kTimeout;
    const DWORD remainingMs = timeoutMs - static_cast<DWORD>(elapsed);

    HANDLE event = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (event == nullptr) return ReportResult::kIoError;
    OVERLAPPED overlapped{};
    overlapped.hEvent = event;
    DWORD received = 0;
    BOOL readCompleted = ReadFile(handle_, reply.data(), kReportBytes, &received, &overlapped);
    DWORD readError = readCompleted ? ERROR_SUCCESS : GetLastError();
    if (!readCompleted && readError == ERROR_IO_PENDING) {
      const DWORD waitResult = WaitForSingleObject(event, remainingMs);
      if (waitResult == WAIT_TIMEOUT) {
        CancelIoEx(handle_, &overlapped);
        WaitForSingleObject(event, INFINITE);
        DWORD ignored = 0;
        GetOverlappedResult(handle_, &overlapped, &ignored, FALSE);
        CloseHandle(event);
        return ReportResult::kTimeout;
      }
      if (waitResult != WAIT_OBJECT_0) {
        CancelIoEx(handle_, &overlapped);
        WaitForSingleObject(event, INFINITE);
        DWORD ignored = 0;
        GetOverlappedResult(handle_, &overlapped, &ignored, FALSE);
        CloseHandle(event);
        return ReportResult::kIoError;
      }
      readCompleted = GetOverlappedResult(handle_, &overlapped, &received, FALSE);
      if (!readCompleted) readError = GetLastError();
    }
    CloseHandle(event);
    if (!readCompleted) return classifyIoError(readError);
    if (received != kReportBytes) return ReportResult::kIoError;
    std::copy(request.end() - kFinalPaddingBytes, request.end(), previousReportTail_.begin());
    expectedReportOffset_ = request[5] == 0x50 && request[6] == 0x01
        ? 0 : static_cast<std::uint16_t>(expectedReportOffset_ + kReportPayloadBytes);
    return ReportResult::kSuccess;
  }

  bool closeOwned() {
    if (connectionContext_) connectionContext_->lifecycle.close();
    if (notification_ != nullptr) {
      if (CM_Unregister_Notification(notification_) != CR_SUCCESS) {
        cleanupFailed_ = true;
        return false;
      }
      notification_ = nullptr;
    }
    if (handle_ != INVALID_HANDLE_VALUE) {
      if (!CloseHandle(handle_)) {
        cleanupFailed_ = true;
        return false;
      }
      handle_ = INVALID_HANDLE_VALUE;
    }
    connectionContext_.reset();
    openPath_.clear();
    openInstanceId_.clear();
    lastCandidate_.reset();
    expectedReportOffset_ = 0;
    previousReportTail_.fill(0);
    releaseOwnerMutex();
    cleanupFailed_ = false;
    return true;
  }

 private:
  bool validateRgbReport(const std::array<UCHAR, kReportBytes>& report) const {
    if (report[0] != kReportId || report[3] != kRgbCommand || report[7] != 0) return false;
    const std::uint16_t offset = static_cast<std::uint16_t>(report[5] | (report[6] << 8));
    const std::uint8_t expectedLength = offset == kLastFrameOffset
        ? static_cast<std::uint8_t>(kFinalPayloadBytes)
        : static_cast<std::uint8_t>(kReportPayloadBytes);
    if (offset != expectedReportOffset_ || offset > kLastFrameOffset
        || offset % kReportPayloadBytes != 0 || report[4] != expectedLength) {
      return false;
    }
    if (offset == kLastFrameOffset
        && !std::equal(report.end() - kFinalPaddingBytes, report.end(), previousReportTail_.begin())) {
      return false;
    }
    std::uint32_t sum = 0;
    for (std::size_t index = 3; index < kReportBytes; ++index) sum += report[index];
    const std::uint16_t checksum = static_cast<std::uint16_t>(report[1] | (report[2] << 8));
    return checksum == static_cast<std::uint16_t>(sum & 0xffff);
  }

  static ReportResult classifyIoError(DWORD error) {
    if (error == ERROR_DEVICE_NOT_CONNECTED || error == ERROR_FILE_NOT_FOUND
        || error == ERROR_PATH_NOT_FOUND || error == ERROR_NO_SUCH_DEVICE) {
      return ReportResult::kDisconnected;
    }
    return ReportResult::kIoError;
  }

  static DWORD CALLBACK onDeviceNotification(HCMNOTIFICATION, PVOID context,
                                             CM_NOTIFY_ACTION action,
                                             PCM_NOTIFY_EVENT_DATA eventData, DWORD) {
    auto* connection = static_cast<ConnectionNotificationContext*>(context);
    if (connection != nullptr && action == CM_NOTIFY_ACTION_DEVICEINSTANCEREMOVED
        && eventData != nullptr && eventData->u.DeviceInstance.InstanceId != nullptr
        && _wcsicmp(eventData->u.DeviceInstance.InstanceId, connection->instanceId.c_str()) == 0) {
      connection->lifecycle.observeRemoval();
    }
    return ERROR_SUCCESS;
  }

  bool registerRemovalNotification() {
    CM_NOTIFY_FILTER filter{};
    filter.cbSize = sizeof(filter);
    filter.FilterType = CM_NOTIFY_FILTER_TYPE_DEVICEINSTANCE;
    if (openInstanceId_.size() >= std::size(filter.u.DeviceInstance.InstanceId)) return false;
    if (wcscpy_s(filter.u.DeviceInstance.InstanceId, openInstanceId_.c_str()) != 0) return false;
    auto context = std::make_unique<ConnectionNotificationContext>();
    context->instanceId = openInstanceId_;
    HCMNOTIFICATION registered = nullptr;
    if (CM_Register_Notification(&filter, context.get(), onDeviceNotification, &registered) != CR_SUCCESS
        || registered == nullptr) {
      return false;
    }
    connectionContext_ = std::move(context);
    notification_ = registered;
    return true;
  }

  bool acquireOwnerMutex() {
    if (ownerMutex_ != nullptr) return true;
    const std::wstring sid = currentUserSid();
    if (sid.empty()) {
      mutexAccessDenied_ = true;
      return false;
    }
    const std::wstring sddl = L"D:P(A;;GA;;;SY)(A;;GA;;;" + sid + L")";
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.c_str(), SDDL_REVISION_1, &descriptor, nullptr)) {
      mutexAccessDenied_ = true;
      return false;
    }
    SECURITY_ATTRIBUTES attributes{};
    attributes.nLength = sizeof(attributes);
    attributes.lpSecurityDescriptor = descriptor;
    HANDLE mutex = CreateMutexW(&attributes, FALSE, kOwnerMutexName);
    LocalFree(descriptor);
    if (mutex == nullptr) {
      mutexAccessDenied_ = GetLastError() == ERROR_ACCESS_DENIED;
      return false;
    }
    const DWORD waitResult = WaitForSingleObject(mutex, 0);
    if (waitResult == WAIT_TIMEOUT) {
      CloseHandle(mutex);
      return false;
    }
    if (waitResult != WAIT_OBJECT_0 && waitResult != WAIT_ABANDONED) {
      CloseHandle(mutex);
      mutexAccessDenied_ = true;
      return false;
    }
    ownerMutex_ = mutex;
    ownsMutex_ = true;
    mutexAccessDenied_ = false;
    return true;
  }

  void releaseOwnerMutex() {
    if (ownerMutex_ == nullptr) return;
    if (ownsMutex_) ReleaseMutex(ownerMutex_);
    CloseHandle(ownerMutex_);
    ownerMutex_ = nullptr;
    ownsMutex_ = false;
    mutexAccessDenied_ = false;
  }

  HANDLE handle_ = INVALID_HANDLE_VALUE;
  HANDLE ownerMutex_ = nullptr;
  HCMNOTIFICATION notification_ = nullptr;
  std::unique_ptr<ConnectionNotificationContext> connectionContext_;
  std::optional<Candidate> lastCandidate_;
  std::wstring openPath_;
  std::wstring openInstanceId_;
  bool ownsMutex_ = false;
  bool mutexAccessDenied_ = false;
  bool cleanupFailed_ = false;
  std::uint16_t expectedReportOffset_ = 0;
  std::array<UCHAR, kFinalPaddingBytes> previousReportTail_{};
};

bool readBoundedLine(std::string& line) {
  line.clear();
  for (;;) {
    const int next = std::cin.get();
    if (next == EOF) return !line.empty();
    if (next == '\n') return true;
    if (next == '\r') continue;
    if (line.size() >= kMaxLineBytes) return false;
    line.push_back(static_cast<char>(next));
  }
}

bool parseRequest(const std::string& line, std::uint32_t& requestId, std::string& command) {
  constexpr std::string_view prefix = "GHID/1 ";
  if (!line.starts_with(prefix)) return false;
  const std::size_t idEnd = line.find(' ', prefix.size());
  if (idEnd == std::string::npos || idEnd == prefix.size()) return false;
  const char* begin = line.data() + prefix.size();
  const char* end = line.data() + idEnd;
  const auto parsed = std::from_chars(begin, end, requestId);
  if (parsed.ec != std::errc{} || parsed.ptr != end || requestId == 0) return false;
  command = line.substr(idEnd + 1);
  return !command.empty();
}

const char* discoveryCode(DiscoveryKind kind) {
  switch (kind) {
    case DiscoveryKind::kSupported: return "FOUND";
    case DiscoveryKind::kNone: return "NONE";
    case DiscoveryKind::kUnsupported: return "UNSUPPORTED";
    case DiscoveryKind::kAmbiguous: return "AMBIGUOUS";
    case DiscoveryKind::kAccessDenied: return "ACCESS_DENIED";
    case DiscoveryKind::kIoError: return "IO_ERROR";
    case DiscoveryKind::kRevisionMismatch: return "REVISION_MISMATCH";
    case DiscoveryKind::kWrongInterface: return "WRONG_INTERFACE";
    case DiscoveryKind::kWrongUsagePage: return "WRONG_USAGE_PAGE";
    case DiscoveryKind::kWrongUsage: return "WRONG_USAGE";
    case DiscoveryKind::kInvalidDescriptor: return "INVALID_DESCRIPTOR";
  }
  return "IO_ERROR";
}

const char* openCode(OpenResult result) {
  switch (result) {
    case OpenResult::kOpened: return "OPENED";
    case OpenResult::kBusy: return "BUSY";
    case OpenResult::kAccessDenied: return "ACCESS_DENIED";
    case OpenResult::kDisconnected: return "DISCONNECTED";
    case OpenResult::kUnsupported: return "UNSUPPORTED";
    case OpenResult::kAmbiguous: return "AMBIGUOUS";
    case OpenResult::kIoError: return "IO_ERROR";
  }
  return "IO_ERROR";
}

bool parseReportCommand(std::string_view command, DWORD& timeoutMs,
                        std::array<UCHAR, kReportBytes>& report) {
  constexpr std::string_view prefix = "REPORT ";
  if (!command.starts_with(prefix)) return false;
  const std::size_t timeoutEnd = command.find(' ', prefix.size());
  if (timeoutEnd == std::string_view::npos) return false;
  const char* timeoutBegin = command.data() + prefix.size();
  const char* timeoutFinish = command.data() + timeoutEnd;
  const auto timeoutResult = std::from_chars(timeoutBegin, timeoutFinish, timeoutMs);
  if (timeoutResult.ec != std::errc{} || timeoutResult.ptr != timeoutFinish
      || timeoutMs == 0 || timeoutMs > 200) return false;

  const std::string_view encoded = command.substr(timeoutEnd + 1);
  if (encoded.size() != kReportBytes * 2) return false;
  const auto nibble = [](char value, UCHAR& result) {
    if (value >= '0' && value <= '9') result = static_cast<UCHAR>(value - '0');
    else if (value >= 'A' && value <= 'F') result = static_cast<UCHAR>(value - 'A' + 10);
    else if (value >= 'a' && value <= 'f') result = static_cast<UCHAR>(value - 'a' + 10);
    else return false;
    return true;
  };
  for (std::size_t index = 0; index < kReportBytes; ++index) {
    UCHAR high = 0;
    UCHAR low = 0;
    if (!nibble(encoded[index * 2], high) || !nibble(encoded[index * 2 + 1], low)) return false;
    report[index] = static_cast<UCHAR>((high << 4) | low);
  }
  return true;
}

std::string encodeReport(const std::array<UCHAR, kReportBytes>& report) {
  constexpr char kHex[] = "0123456789ABCDEF";
  std::string encoded(kReportBytes * 2, '0');
  for (std::size_t index = 0; index < kReportBytes; ++index) {
    encoded[index * 2] = kHex[report[index] >> 4];
    encoded[index * 2 + 1] = kHex[report[index] & 0x0f];
  }
  return encoded;
}

const char* reportCode(Helper::ReportResult result) {
  switch (result) {
    case Helper::ReportResult::kSuccess: return "REPORT";
    case Helper::ReportResult::kInvalid: return "PROTOCOL_ERROR";
    case Helper::ReportResult::kNotSubmittedDisconnected: return "REPORT_NOT_SUBMITTED";
    case Helper::ReportResult::kDisconnected: return "DISCONNECTED";
    case Helper::ReportResult::kTimeout: return "REPORT_TIMEOUT";
    case Helper::ReportResult::kIoError: return "REPORT_ERROR";
  }
  return "REPORT_ERROR";
}

}  // namespace

int wmain() {
#if !defined(_M_X64)
  return 2;
#endif
  SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
  DWORD sessionId = 0;
  if (!ProcessIdToSessionId(GetCurrentProcessId(), &sessionId)) return 3;
  std::cout << "GHID/1 READY X64 " << sessionId << '\n' << std::flush;

  Helper helper;
  std::string line;
  while (readBoundedLine(line)) {
    std::uint32_t requestId = 0;
    std::string command;
    if (!parseRequest(line, requestId, command)) return 4;
    const char* result = "PROTOCOL_ERROR";
    std::string responsePayload;
    if (command == "DISCOVER") {
      result = discoveryCode(helper.discover());
    } else if (command.starts_with("IDENTITY ")) {
      if (helper.identityHmac(std::string_view(command).substr(9), responsePayload)) result = "IDENTITY";
      SecureZeroMemory(command.data(), command.size());
      SecureZeroMemory(line.data(), line.size());
    } else if (command == "OPEN") {
      result = openCode(helper.open());
    } else if (command == "POLL") {
      result = helper.pollConnected() ? "CONNECTED" : "DISCONNECTED";
    } else if (command == "CLOSE") {
      result = helper.closeOwned() ? "CLOSED" : "IO_ERROR";
    } else if (command.starts_with("REPORT ")) {
      DWORD timeoutMs = 0;
      std::array<UCHAR, kReportBytes> request{};
      std::array<UCHAR, kReportBytes> reply{};
      if (parseReportCommand(command, timeoutMs, request)) {
        const Helper::ReportResult reportResult = helper.exchangeRgbReport(request, timeoutMs, reply);
        result = reportCode(reportResult);
        if (reportResult == Helper::ReportResult::kSuccess) responsePayload = encodeReport(reply);
      }
    } else if (command == "QUIT") {
      helper.closeOwned();
      std::cout << "GHID/1 " << requestId << " BYE\n" << std::flush;
      return 0;
    }
    std::cout << "GHID/1 " << requestId << ' ' << result;
    if (!responsePayload.empty()) std::cout << ' ' << responsePayload;
    std::cout << '\n' << std::flush;
  }
  return 0;
}
