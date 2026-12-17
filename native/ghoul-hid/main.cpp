#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0A00

#include <windows.h>
#include <cfgmgr32.h>
#include <hidsdi.h>
#include <hidpi.h>
#include <setupapi.h>
#include <sddl.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <charconv>
#include <cstddef>
#include <cstdint>
#include <cwctype>
#include <iostream>
#include <iterator>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#pragma comment(lib, "cfgmgr32.lib")
#pragma comment(lib, "hid.lib")
#pragma comment(lib, "setupapi.lib")
#pragma comment(lib, "advapi32.lib")

namespace {

constexpr std::uint16_t kVendorId = 0x320F;
constexpr std::uint16_t kProductId = 0x5078;
constexpr std::uint16_t kUsbRevision = 0x0103;
constexpr std::uint16_t kUsagePage = 0xFF1C;
constexpr std::uint16_t kUsage = 0x0092;
constexpr std::uint8_t kReportId = 0x04;
constexpr std::uint16_t kReportBytes = 64;
constexpr std::size_t kMaxLineBytes = 128;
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
  ~Helper() { closeOwned(); }

  DiscoveryKind discover() {
    const Discovery result = discoverCollection();
    if (result.kind == DiscoveryKind::kSupported) lastCandidate_ = result.candidate;
    else lastCandidate_.reset();
    return result.kind;
  }

  OpenResult open() {
    if (handle_ != INVALID_HANDLE_VALUE) return OpenResult::kOpened;
    if (!lastCandidate_) return OpenResult::kDisconnected;

    const Discovery fresh = discoverCollection();
    if (fresh.kind == DiscoveryKind::kAmbiguous) return OpenResult::kAmbiguous;
    if (fresh.kind != DiscoveryKind::kSupported || fresh.candidate.path != lastCandidate_->path) {
      return fresh.kind == DiscoveryKind::kUnsupported ? OpenResult::kUnsupported
          : fresh.kind == DiscoveryKind::kAccessDenied ? OpenResult::kAccessDenied
          : fresh.kind == DiscoveryKind::kIoError ? OpenResult::kIoError
          : OpenResult::kDisconnected;
    }
    if (!acquireOwnerMutex()) return mutexAccessDenied_ ? OpenResult::kAccessDenied : OpenResult::kBusy;

    HANDLE opened = CreateFileW(fresh.candidate.path.c_str(), GENERIC_READ | GENERIC_WRITE,
                                FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
                                FILE_ATTRIBUTE_NORMAL, nullptr);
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
      // Enumeration polling remains available when PnP notification registration is denied.
    }
    return OpenResult::kOpened;
  }

  bool pollConnected() {
    if (handle_ == INVALID_HANDLE_VALUE) return false;
    if (removalObserved_.exchange(false)
        || validateDescriptor(handle_) != DescriptorResult::kSupported) {
      closeOwned();
      return false;
    }
    const Candidate current{openPath_, openInstanceId_};
    if (!sameCollectionPresent(current)) {
      closeOwned();
      return false;
    }
    return true;
  }

  bool closeOwned() {
    if (notification_ != nullptr) {
      CM_Unregister_Notification(notification_);
      notification_ = nullptr;
    }
    if (handle_ != INVALID_HANDLE_VALUE) {
      if (!CloseHandle(handle_)) return false;
      handle_ = INVALID_HANDLE_VALUE;
    }
    openPath_.clear();
    openInstanceId_.clear();
    lastCandidate_.reset();
    removalObserved_.store(false);
    releaseOwnerMutex();
    return true;
  }

 private:
  static DWORD CALLBACK onDeviceNotification(HCMNOTIFICATION, PVOID context,
                                             CM_NOTIFY_ACTION action, PCM_NOTIFY_EVENT_DATA,
                                             DWORD) {
    if (action == CM_NOTIFY_ACTION_DEVICEINSTANCEREMOVED) {
      static_cast<Helper*>(context)->removalObserved_.store(true);
    }
    return ERROR_SUCCESS;
  }

  bool registerRemovalNotification() {
    CM_NOTIFY_FILTER filter{};
    filter.cbSize = sizeof(filter);
    filter.FilterType = CM_NOTIFY_FILTER_TYPE_DEVICEINSTANCE;
    if (openInstanceId_.size() >= std::size(filter.u.DeviceInstance.InstanceId)) return false;
    if (wcscpy_s(filter.u.DeviceInstance.InstanceId, openInstanceId_.c_str()) != 0) return false;
    return CM_Register_Notification(&filter, this, onDeviceNotification, &notification_) == CR_SUCCESS;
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
  std::optional<Candidate> lastCandidate_;
  std::wstring openPath_;
  std::wstring openInstanceId_;
  std::atomic<bool> removalObserved_{false};
  bool ownsMutex_ = false;
  bool mutexAccessDenied_ = false;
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
  return !command.empty() && command.find(' ') == std::string::npos;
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
    if (command == "DISCOVER") {
      result = discoveryCode(helper.discover());
    } else if (command == "OPEN") {
      result = openCode(helper.open());
    } else if (command == "POLL") {
      result = helper.pollConnected() ? "CONNECTED" : "DISCONNECTED";
    } else if (command == "CLOSE") {
      result = helper.closeOwned() ? "CLOSED" : "IO_ERROR";
    } else if (command == "QUIT") {
      helper.closeOwned();
      std::cout << "GHID/1 " << requestId << " BYE\n" << std::flush;
      return 0;
    }
    std::cout << "GHID/1 " << requestId << ' ' << result << '\n' << std::flush;
  }
  return 0;
}
