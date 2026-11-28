import XCTest

extension XCUIElement {
    /// Taps a text field until the keyboard is up, so typing has a field to go to. A tap right after scrolling can land
    /// while the list still settles and leave the field without focus (main run 46179668210: "neither element nor any
    /// descendant has keyboard focus"). For the first field a test types into: a keyboard already up from another field
    /// would pass at once.
    @MainActor
    func focusForTyping(in app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<3 {
            tap()
            if app.keyboards.firstMatch.waitForExistence(timeout: 2) { return }
        }
        XCTFail("No keyboard for \(identifier)", file: file, line: line)
    }
}
