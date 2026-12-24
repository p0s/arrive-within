// The only authority for an age request is the current system mandate.
// Eligibility, a store rating, locale, a purchase or an update are not mandates.
struct RegionAgePolicy {
  enum Band: Equatable {
    case child, youngerTeen, olderTeen, adult

    init?(lower: Int?, upper: Int?) {
      switch (lower, upper) {
      case (nil, 12), (nil, 13): self = .child
      case (13, 15), (13, 16): self = .youngerTeen
      case (16, 17), (16, 18): self = .olderTeen
      case (18, nil): self = .adult
      default: return nil
      }
    }
  }

  struct Change {
    let firstBuild: Int
    let description: String

    func applies(originalBuild: String) -> Bool {
      guard let number = Int(originalBuild), number > 0 else { return true }
      return number < firstBuild
    }
  }

  enum Action: Equatable {
    case proceed, retry, askParent, notifyAdult
  }

  let eligible: Bool
  let ageRequired: Bool
  let parentRequired: Bool
  let adultNoticeRequired: Bool

  @MainActor
  func evaluate(
    changed: Bool,
    request: () async throws -> Band?
  ) async throws -> Action {
    guard eligible else { return .proceed }
    guard ageRequired else {
      // A change-only mandate never authorizes querying age.
      if changed && parentRequired && adultNoticeRequired { return .retry }
      if changed && parentRequired { return .askParent }
      if changed && adultNoticeRequired { return .notifyAdult }
      return .proceed
    }
    guard let band = try await request() else { return .retry }
    guard changed else { return .proceed }
    switch band {
    case .child, .youngerTeen, .olderTeen: return parentRequired ? .askParent : .proceed
    case .adult: return adultNoticeRequired ? .notifyAdult : .proceed
    }
  }
}
