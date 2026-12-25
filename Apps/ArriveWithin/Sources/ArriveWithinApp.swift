import AppIntents
import SwiftUI

@main
@MainActor
struct ArriveWithinApp: App {
  @State private var model: AppModel
  @Environment(\.scenePhase) private var scenePhase

  init() {
    let model = AppModel(dependencies: .live())
    _model = State(initialValue: model)
    // Siri and Shortcuts act on this same model; register before any intent runs.
    let practiceIntents = PracticeIntentController(model: model)
    AppDependencyManager.shared.add(dependency: practiceIntents)
    ArriveWithinShortcuts.updateAppShortcutParameters()
  }

  var body: some Scene {
    WindowGroup {
      AppRootView(model: model)
        .preferredColorScheme(uiTestColorScheme)
        .task { await model.start() }
        .onChange(of: scenePhase) { _, newPhase in
          guard newPhase == .active else { return }
          Task { await model.updateForForeground() }
        }
        .regionAgeGate()
    }
    .commands {
      CommandMenu("commands.navigation") {
        Button("navigation.garden") { model.selectedSection = .garden }
          .keyboardShortcut("1", modifiers: .command)
        Button("navigation.practice") { model.selectedSection = .practice }
          .keyboardShortcut("2", modifiers: .command)
        Button("navigation.journey") { model.selectedSection = .journey }
          .keyboardShortcut("3", modifiers: .command)
        Button("navigation.journal") { model.selectedSection = .journal }
          .keyboardShortcut("4", modifiers: .command)
      }
    }
  }

  private var uiTestColorScheme: ColorScheme? {
    #if DEBUG
      let arguments = ProcessInfo.processInfo.arguments
      if arguments.contains("-ui-test-light-appearance") { return .light }
      if arguments.contains("-ui-test-dark-appearance") { return .dark }
    #endif
    return nil
  }
}
