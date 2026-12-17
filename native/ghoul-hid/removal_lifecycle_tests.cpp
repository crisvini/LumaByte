#include "removal_lifecycle.h"

#include <condition_variable>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <thread>

namespace {

void require(bool condition, const char* message) {
  if (condition) return;
  std::cerr << "FAIL: " << message << '\n';
  std::exit(EXIT_FAILURE);
}

void removalBeforePollingIsSticky() {
  ghoul_hid::RemovalLifecycle lifecycle;
  lifecycle.observeRemoval();
  require(!lifecycle.pollConnected([] { return true; }),
          "removal before polling must fail closed");
  require(lifecycle.removalObserved(), "polling must not consume removal state");
  require(!lifecycle.tryBeginReportSubmission(), "removed handle must reject reports");
}

void removalDuringPollingIsNotLost() {
  ghoul_hid::RemovalLifecycle lifecycle;
  const bool connected = lifecycle.pollConnected([&lifecycle] {
    // Deterministically place the callback while descriptor/collection checks
    // are in progress.
    lifecycle.observeRemoval();
    return true;
  });
  require(!connected, "removal arriving during polling must fail closed");
  require(!lifecycle.tryBeginReportSubmission(),
          "a report must not start after removal was observed");
}

void removalBetweenCheckAndSubmissionBlocksOutput() {
  ghoul_hid::RemovalLifecycle lifecycle;
  require(lifecycle.pollConnected([] { return true; }), "present device must pass polling");
  lifecycle.observeRemoval();
  require(!lifecycle.tryBeginReportSubmission(),
          "removal after polling but before submission must block output");
}

void removalDuringInflightSubmissionDoesNotAllowAnotherReport() {
  ghoul_hid::RemovalLifecycle lifecycle;
  require(lifecycle.tryBeginReportSubmission(), "first report must cross submission boundary");
  lifecycle.observeRemoval();
  lifecycle.finishReportSubmission();
  require(!lifecycle.tryBeginReportSubmission(),
          "removal during an in-flight report must block every later report");
}

void closeWithPendingNotificationRemainsClosed() {
  ghoul_hid::RemovalLifecycle lifecycle;
  lifecycle.close();
  lifecycle.observeRemoval();
  require(lifecycle.removalObserved(), "pending removal must remain recorded through close");
  require(!lifecycle.pollConnected([] { return true; }), "closed handle must not reconnect");
  require(!lifecycle.tryBeginReportSubmission(), "closed handle must reject reports");
}

void newConnectionHasIndependentRemovalState() {
  ghoul_hid::RemovalLifecycle previousConnection;
  ghoul_hid::RemovalLifecycle newConnection;
  previousConnection.close();
  previousConnection.observeRemoval();
  require(newConnection.tryBeginReportSubmission(),
          "a freshly discovered handle must start with clean notification state");
  newConnection.finishReportSubmission();
}

void callbackAndSubmissionHaveAStableAtomicOrder() {
  ghoul_hid::RemovalLifecycle removalWins;
  std::mutex mutex;
  std::condition_variable changed;
  bool callbackDelivered = false;
  std::thread callback([&] {
    removalWins.observeRemoval();
    {
      std::lock_guard lock(mutex);
      callbackDelivered = true;
    }
    changed.notify_one();
  });
  {
    std::unique_lock lock(mutex);
    changed.wait(lock, [&] { return callbackDelivered; });
  }
  callback.join();
  require(!removalWins.tryBeginReportSubmission(),
          "callback ordered first must prevent report submission");

  ghoul_hid::RemovalLifecycle submissionWins;
  require(submissionWins.tryBeginReportSubmission(),
          "report ordered first may be in flight when removal arrives");
  submissionWins.observeRemoval();
  submissionWins.finishReportSubmission();
  require(!submissionWins.tryBeginReportSubmission(),
          "removal ordered after submission must prevent the next report");
}

}  // namespace

int main() {
  removalBeforePollingIsSticky();
  removalDuringPollingIsNotLost();
  removalBetweenCheckAndSubmissionBlocksOutput();
  removalDuringInflightSubmissionDoesNotAllowAnotherReport();
  closeWithPendingNotificationRemainsClosed();
  newConnectionHasIndependentRemovalState();
  callbackAndSubmissionHaveAStableAtomicOrder();
  std::cout << "Ghoul HID removal lifecycle tests passed.\n";
  return EXIT_SUCCESS;
}
