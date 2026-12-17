#pragma once

#include <atomic>
#include <cstdint>
#include <utility>

namespace ghoul_hid {

// One instance belongs to exactly one opened HID handle. Removal is sticky for
// that handle, and the atomic state transition orders removal against report
// submission without holding a lock across HID I/O.
class RemovalLifecycle final {
 public:
  void observeRemoval() noexcept {
    state_.fetch_or(kRemovalObserved, std::memory_order_seq_cst);
  }

  template <typename DeviceChecks>
  bool pollConnected(DeviceChecks&& deviceChecks) {
    if (!available()) return false;
    if (!std::forward<DeviceChecks>(deviceChecks)() || !available()) {
      close();
      return false;
    }
    return true;
  }

  bool tryBeginReportSubmission() noexcept {
    std::uint32_t current = state_.load(std::memory_order_seq_cst);
    for (;;) {
      if ((current & (kRemovalObserved | kClosed | kSubmissionInFlight)) != 0) return false;
      if (state_.compare_exchange_weak(current, current | kSubmissionInFlight,
                                       std::memory_order_seq_cst,
                                       std::memory_order_seq_cst)) {
        return true;
      }
    }
  }

  void finishReportSubmission() noexcept {
    state_.fetch_and(~kSubmissionInFlight, std::memory_order_seq_cst);
  }

  void close() noexcept { state_.fetch_or(kClosed, std::memory_order_seq_cst); }

  bool removalObserved() const noexcept {
    return (state_.load(std::memory_order_seq_cst) & kRemovalObserved) != 0;
  }

  bool available() const noexcept {
    return (state_.load(std::memory_order_seq_cst) & (kRemovalObserved | kClosed)) == 0;
  }

 private:
  static constexpr std::uint32_t kRemovalObserved = 1u << 0;
  static constexpr std::uint32_t kClosed = 1u << 1;
  static constexpr std::uint32_t kSubmissionInFlight = 1u << 2;
  std::atomic<std::uint32_t> state_{0};
};

}  // namespace ghoul_hid
