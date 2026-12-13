import SwiftUI

struct AppRootView: View {
  @Bindable var model: AppModel
  @Environment(\.colorScheme) private var colorScheme

  var body: some View {
    Group {
      switch model.launchPhase {
      case .loading:
        LoadingView()
      case .firstUse:
        FirstUseView(model: model)
      case .ready:
        ProductShell(model: model)
      case .failed:
        LocalErrorView(model: model)
      }
    }
    .environment(\.locale, model.appLocale)
    .modifier(UITestDynamicTypeOverrideModifier())
    .tint(AppTheme.accent(for: colorScheme))
    .sheet(
      isPresented: Binding(
        get: { model.recoveryAssessment != nil },
        set: { _ in }
      )
    ) {
      RecoveryView(model: model)
        .interactiveDismissDisabled()
    }
  }
}

private struct UITestDynamicTypeOverrideModifier: ViewModifier {
  @ViewBuilder
  func body(content: Content) -> some View {
    #if DEBUG
      if ProcessInfo.processInfo.arguments.contains("-ui-test-dynamic-type-ax5") {
        content.environment(\.dynamicTypeSize, .accessibility5)
      } else {
        content
      }
    #else
      content
    #endif
  }
}

private struct LoadingView: View {
  var body: some View {
    ZStack {
      GardenBackdrop()
      ProgressView()
        .controlSize(.large)
        .accessibilityIdentifier("app.loading")
    }
  }
}

private struct LocalErrorView: View {
  let model: AppModel

  var body: some View {
    ZStack {
      GardenBackdrop()
      VStack(spacing: AppTheme.Spacing.generous) {
        Image(systemName: "leaf.circle")
          .font(.system(size: 46, weight: .light))
        Text("common.error")
          .multilineTextAlignment(.center)
          .frame(maxWidth: 360)
        Button("common.retry") {
          Task { await model.retryLoad() }
        }
        .prominentActionButton()
      }
      .padding()
    }
  }
}

private struct FirstUseView: View {
  let model: AppModel
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    ZStack {
      GardenBackdrop()
      GeometryReader { proxy in
        ScrollView {
          VStack(alignment: .leading, spacing: AppTheme.Spacing.generous) {
            ValleyIllustration()
              .frame(height: min(310, max(138, proxy.size.height * 0.34)))
              .clipShape(RoundedRectangle(cornerRadius: 32, style: .continuous))
              .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: AppTheme.Spacing.compact) {
              Text("onboarding.eyebrow")
                .font(.footnote.weight(.semibold))
                .tracking(1.6)
                .foregroundStyle(.tint)
                .textCase(.uppercase)
              Text("onboarding.title")
                .font(.system(.largeTitle, design: .serif, weight: .medium))
                .accessibilityIdentifier("onboarding.title")
              Text("onboarding.subtitle")
                .font(.title3)
                .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            VStack(spacing: AppTheme.Spacing.standard) {
              Button {
                Task { await model.beginFirstPractice() }
              } label: {
                Label("onboarding.begin", systemImage: "play.fill")
                  .frame(maxWidth: .infinity)
              }
              .prominentActionButton()
              .controlSize(.large)
              .accessibilityIdentifier("onboarding.begin")

              Button {
                Task { await model.exploreGarden() }
              } label: {
                Text("onboarding.explore")
                  .font(.body.weight(.semibold))
                  .foregroundStyle(.primary)
                  .frame(maxWidth: .infinity)
                  .padding(.vertical, 10)
                  .background(.primary.opacity(0.04), in: Capsule())
                  .overlay {
                    Capsule().stroke(.primary.opacity(0.2), lineWidth: 1)
                  }
              }
              .buttonStyle(.plain)
              .accessibilityIdentifier("onboarding.explore")
            }

            Label("onboarding.privacy", systemImage: "lock")
              .font(.footnote)
              .foregroundStyle(.primary)
              .fixedSize(horizontal: false, vertical: true)
              .frame(maxWidth: .infinity)

            if model.dataNotice == .deletionComplete {
              Label("data.delete.complete", systemImage: "checkmark.shield")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.tint)
                .accessibilityIdentifier("data.delete.complete")
            }
          }
          .padding(AppTheme.Spacing.generous)
          .frame(maxWidth: AppTheme.maximumReadableWidth, alignment: .leading)
          .frame(minHeight: proxy.size.height)
          .frame(maxWidth: .infinity)
        }
      }
    }
    .animation(
      AppMotion.gentle(
        reduceMotion: reduceMotion || UITestAccessibilityOverrides.reduceMotion
      ),
      value: model.launchPhase
    )
  }
}

private struct RecoveryView: View {
  let model: AppModel
  @Environment(\.locale) private var locale

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: AppTheme.Spacing.generous) {
        Image(systemName: "pause.circle")
          .font(.system(size: 48, weight: .light))
          .foregroundStyle(.tint)
          .accessibilityHidden(true)
        Text("recovery.title")
          .font(.title.bold())
        Text("recovery.body")
          .foregroundStyle(.secondary)

        if let assessment = model.recoveryAssessment {
          Button {
            Task { await model.confirmRecovery(useMaximumPlausibleTime: false) }
          } label: {
            choice(
              "recovery.confirm.minimum", milliseconds: assessment.lastConfirmedActiveMilliseconds)
          }
          .accessibilityIdentifier("recovery.confirm.minimum")
          .prominentActionButton()

          if assessment.maximumPlausibleActiveMilliseconds
            > assessment.lastConfirmedActiveMilliseconds
          {
            Button {
              Task { await model.confirmRecovery(useMaximumPlausibleTime: true) }
            } label: {
              choice(
                "recovery.confirm.maximum",
                milliseconds: assessment.maximumPlausibleActiveMilliseconds)
            }
            .accessibilityIdentifier("recovery.confirm.maximum")
            .buttonStyle(.bordered)
          }
        }

        Button("recovery.discard", role: .destructive) {
          Task { await model.discardRecoveredSession() }
        }
        .accessibilityIdentifier("recovery.discard")
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(AppTheme.Spacing.generous)
      .disabled(model.isResolvingRecovery)
    }
    .presentationDetents([.medium, .large])
  }

  private func choice(_ title: LocalizedStringKey, milliseconds: Int64) -> some View {
    VStack(alignment: .leading) {
      Text(title)
      Text(
        Duration.milliseconds(milliseconds).formatted(
          .units(allowed: [.hours, .minutes, .seconds], width: .abbreviated).locale(locale)
        )
      )
      .monospacedDigit()
    }
    .fixedSize(horizontal: false, vertical: true)
  }
}
