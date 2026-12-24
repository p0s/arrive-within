#if os(iOS)
  import CryptoKit
  import DeclaredAgeRange
  import PermissionKit
  import StoreKit
  import SwiftUI

  extension View {
    /// Only on the main application window, outside all startup tasks and presentations.
    @ViewBuilder
    func regionAgeGate(change: RegionAgePolicy.Change? = nil) -> some View {
      if #available(iOS 26.4, *) {
        modifier(RegionAgeGate(change: change))
      } else {
        // Earlier systems cannot affirm a mandatory request.
        self
      }
    }
  }

  @available(iOS 26.4, *)
  private struct RegionAgeGate: ViewModifier {
    let change: RegionAgePolicy.Change?
    @Environment(\.scenePhase) private var phase
    @Environment(\.requestAgeRange) private var requestAgeRange
    @Environment(\.showSignificantUpdateAcknowledgment) private var acknowledge
    @ObservedObject private var session = RegionAgeSession.shared

    func body(content: Content) -> some View {
      Group {
        switch session.state {
        case .ready:
          content
        case .loading:
          ProgressView()
        case .retry, .denied:
          VStack(spacing: 16) {
            if case .denied = session.state {
              Text("Approval required")
            } else {
              Text("Age check unavailable")
            }
            Button("Retry") { check(force: true) }
          }.padding()
        case .permission(let question):
          VStack(spacing: 16) {
            Text(verbatim: question.topic.description)
            PermissionButton(question: question) {
              Label("Ask for approval", systemImage: "person.2")
            }
          }.multilineTextAlignment(.center).padding()
        }
      }
      .onChange(of: phase, initial: true) { _, value in
        if value == .active { check(force: false) }
        if value == .background { session.backgrounded = true }
      }
    }

    private func check(force: Bool) {
      session.start(
        change: change, force: force, request: requestAgeRange, acknowledge: acknowledge)
    }
  }

  @available(iOS 26.4, *)
  @MainActor
  private final class RegionAgeSession: ObservableObject {
    static let shared = RegionAgeSession()
    typealias Question = PermissionQuestion<SignificantAppUpdateTopic>
    enum State {
      case loading, ready, retry, denied
      case permission(Question)
    }
    @Published private(set) var state: State = .loading
    var backgrounded = false
    private var checking = false
    private var started = false
    private var knownRequired = false
    private var checkedScope: String?
    private var pendingScope: String?

    // Only release metadata, the pending question and a change-specific receipt.
    // Never serialize age, declaration, identity, raw transactions or regional flags.
    private struct Record: Codable {
      var rating: Int?
      var handled: String?
      var pending: String?
      var question: Question?
      var pendingRating: Int?
    }

    private static func file() throws -> URL {
      let directory = try FileManager.default.url(
        for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      return directory.appendingPathComponent("SignificantUpdate.json")
    }

    private func read() throws -> Record {
      let file = try Self.file()
      if !FileManager.default.fileExists(atPath: file.path) { return Record() }
      return try JSONDecoder().decode(Record.self, from: Data(contentsOf: file))
    }

    private func save(_ record: Record) throws {
      var file = try Self.file()
      let data = try JSONEncoder().encode(record)
      try data.write(to: file, options: [.atomic, .completeFileProtection])
      var attributes = URLResourceValues()
      attributes.isExcludedFromBackup = true
      try file.setResourceValues(attributes)
    }

    private init() {
      Task {
        for await response in AskCenter.shared.responses(for: SignificantAppUpdateTopic.self) {
          do {
            var record = try read()
            guard let pending = record.pending, response.question.id == record.question?.id,
              response.question.topic.description == record.question?.topic.description
            else { continue }
            if response.choice.answer == .approval {
              record.handled = pending
              record.rating = record.pendingRating ?? record.rating
            }
            record.pendingRating = nil
            record.question = nil
            record.pending = nil
            try save(record)
            guard pending == pendingScope else { continue }
            pendingScope = nil
            if response.choice.answer == .approval {
              checkedScope = pending
              state = .ready
            } else {
              state = .denied
            }
          } catch { state = .retry }
        }
      }
    }

    func start(
      change: RegionAgePolicy.Change?, force: Bool,
      request: DeclaredAgeRangeAction, acknowledge: SignificantUpdateAction
    ) {
      guard !checking, force || !started || backgrounded else { return }
      started = true
      backgrounded = false
      checking = true
      pendingScope = nil
      if force { state = .loading }
      Task {
        defer { checking = false }
        do {
          let service = AgeRangeService.shared
          let eligible = try await service.isEligibleForAgeFeatures
          guard eligible else {
            unrestricted()
            return
          }
          let features = try await service.requiredRegulatoryFeatures
          let policy = RegionAgePolicy(
            eligible: eligible,
            ageRequired: features.contains(.declaredAgeRangeRequired),
            parentRequired: features.contains(.significantAppChangeRequiresParentalConsent),
            adultNoticeRequired: features.contains(.significantAppChangeRequiresAdultNotification))
          guard policy.ageRequired || policy.parentRequired || policy.adultNoticeRequired else {
            unrestricted()
            return
          }
          knownRequired = true
          try await run(policy, change: change, request: request, acknowledge: acknowledge)
        } catch {
          // A service failure cannot justify requesting age or clearing a known restriction.
          let unresolved = (try? read().pending) != nil
          state = knownRequired || unresolved ? .retry : .ready
        }
      }
    }

    private func unrestricted() {
      checkedScope = nil
      pendingScope = nil
      knownRequired = false
      state = .ready
    }

    private func run(
      _ policy: RegionAgePolicy, change: RegionAgePolicy.Change?,
      request: DeclaredAgeRangeAction, acknowledge: SignificantUpdateAction
    ) async throws {
      let verified: AppTransaction?
      if case .verified(let transaction) = try? await AppTransaction.shared {
        verified = transaction
      } else {
        verified = nil
      }
      let rating = await AppStore.ageRatingCode
      var record = try read()
      if record.pending != nil && rating == nil && record.pendingRating != nil {
        state = .retry
        return
      }
      let ratingChanged = rating != nil && record.rating != nil && rating != record.rating
      var changes: [String] = []
      let applies = change?.applies(originalBuild: verified?.originalAppVersion ?? "") == true
      if let change, applies {
        changes.append(change.description)
      }
      if ratingChanged { changes.append(String(localized: "The age rating changed.")) }
      let description = changes.joined(separator: "\n")
      // App-scoped and change-specific, never used for analytics or sent off device.
      let scope = verified.map { app in
        let revision = applies ? change?.firstBuild ?? 0 : 0
        let context =
          "\(app.appTransactionID)|\(rating ?? -1)|\(revision)|\(policy.ageRequired)"
          + "|\(policy.parentRequired)|\(policy.adultNoticeRequired)"
        return Data(SHA256.hash(data: Data(context.utf8))).base64EncodedString()
      }
      if let scope, scope == checkedScope, case .ready = state { return }
      pendingScope = nil
      if case .ready = state { state = .loading }
      if let scope, record.pending == scope, let question = record.question {
        pendingScope = scope
        state = .permission(question)
        return
      }
      let changed = !changes.isEmpty && (scope == nil || record.handled != scope)
      let action = try await policy.evaluate(changed: changed) {
        guard case .sharing(let range) = try await request(ageGates: 13, 16, 18) else { return nil }
        let band = RegionAgePolicy.Band(lower: range.lowerBound, upper: range.upperBound)
        if band == .adult && changed && policy.adultNoticeRequired {
          // Only a confirmed adult may acknowledge a mandatory change.
          guard #available(iOS 26.5, *), range.ageRangeDeclaration == .confirmed else { return nil }
        }
        return band
      }
      switch action {
      case .retry:
        state = .retry
        return
      case .askParent:
        guard let scope else {
          state = .retry
          return
        }
        let question = Question(
          significantAppUpdateTopic: SignificantAppUpdateTopic(description: description))
        record.pending = scope
        record.pendingRating = rating
        record.question = question
        try save(record)
        pendingScope = scope
        state = .permission(question)
        return
      case .notifyAdult:
        guard let scope else {
          state = .retry
          return
        }
        try await acknowledge(updateDescription: description)
        record.handled = scope
      case .proceed: break
      }
      if (rating != nil && rating != record.rating) || action == .notifyAdult {
        record.rating = rating ?? record.rating
        try save(record)
      }
      checkedScope = scope
      pendingScope = nil
      state = .ready
    }
  }
#endif
