import XCTest

/// Plays one night and keeps a picture of every screen.
@MainActor
final class NightTests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() async throws {
        continueAfterFailure = false
    }

    private func launch(_ flags: String...) {
        app.launchArguments = flags
        app.launch()
    }

    private func wait(_ element: XCUIElement, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 15), "\(element) never appeared", line: line)
    }

    private func tap(_ label: String, line: UInt = #line) {
        let button = app.buttons[label].firstMatch
        wait(button, line: line)
        button.tap()
    }

    private func see(_ words: String, line: UInt = #line) {
        let match = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
        XCTAssertTrue(match.waitForExistence(timeout: 15), "“\(words)” is not on screen", line: line)
    }

    private func button(containing words: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    private func keep(_ name: String) {
        // Lets springs and sheets settle.
        Thread.sleep(forTimeInterval: 1.2)
        let picture = XCUIScreen.main.screenshot().pngRepresentation
        guard let folder = ProcessInfo.processInfo.environment["SCREENSHOTS"] else { return }
        do {
            try picture.write(to: URL(filePath: folder).appending(path: name + ".png"))
        } catch {
            XCTFail("Could not save \(name): \(error)")
        }
    }

    private func host(_ name: String) {
        tap("Host a game")
        let field = app.textFields["Your name"]
        wait(field)
        field.tap()
        field.typeText(name)
    }

    private func add(_ names: [String]) {
        tap("Add player")
        let field = app.textFields["Player name"]
        wait(field)
        for name in names {
            field.tap()
            field.typeText(name + "\n")
            see("\(name) added.")
        }
    }

    private func count(_ player: String, _ chips: String) {
        let field = app.textFields["Cash-out amount for \(player)"]
        wait(field)
        field.tap()
        field.typeText(chips)
    }

    func testOneNight() {
        launch("-reset")
        see("Enjoy poker night.")
        keep("01-home")

        tap("Host a game")
        wait(app.textFields["Your name"])
        keep("02-new-game")
        app.textFields["Your name"].tap()
        app.textFields["Your name"].typeText("Maya")
        tap("Start game")

        see("Nobody’s here yet")
        keep("03-room-alone")
        add(["Sam", "Jordan", "Riley"])
        keep("04-add-player")
        tap("Close")
        see("$80")
        keep("05-room")

        tap("Add $20 for Jordan")
        see("Added $20 for Jordan")
        see("$100")
        keep("06-rebuy")

        button(containing: "Edit log").tap()
        see("Jordan rebought $20")
        keep("07-log")
        // The line behind the sheet starts with the time, so this is the log's own row.
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Jordan rebought'")).firstMatch.swipeLeft()
        tap("Remove")
        see("removed by Maya")
        keep("08-log-removed")
        tap("Put back: Jordan rebought $20")
        keep("09-log-put-back")
        tap("Close")
        see("$100")

        liveActivity()

        // What was typed is still there after the app is closed.
        app.terminate()
        launch()
        see("Still open")
        keep("13-home-open")
        tap("Open")
        see("$100")

        tap("End game")
        see("No more buy-ins. Time to count chips.")
        keep("14-end-game")
        tap("Count chips")
        see("$0 of $100 counted, 4 players to go")
        keep("15-count")
        // The game is over, so the Dynamic Island must be empty.
        XCUIDevice.shared.press(.home)
        keep("15-island-gone")
        app.activate()
        // Two buttons on one row must each open only their own sheet.
        tap("Add a rebuy")
        see("Who forgot a rebuy?")
        tap("Close")
        tap("Edit log")
        see("Game log")
        tap("Close")
        count("Maya", "80")
        tap("Next")
        app.textFields["Cash-out amount for Sam"].typeText("20")
        keep("16-count-typing")
        tap("Next")
        app.textFields["Cash-out amount for Jordan"].typeText("0")
        tap("Next")
        app.textFields["Cash-out amount for Riley"].typeText("20")
        tap("Done")
        see("$20 too much")
        see("That’s one buy-in. Did someone forget a rebuy?")
        keep("17-too-much")

        tap("Add a rebuy")
        see("Who forgot a rebuy?")
        keep("18-forgot-a-rebuy")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Riley'")).firstMatch.tap()
        see("Added $20 for Riley. All $120 counted.")
        keep("19-counted")

        tap("See who pays")
        see("Jordan pays Maya")
        see("Riley pays Maya")
        keep("20-who-pays")
        tap("Looks right")
        see("You’re getting $60")
        keep("21-finished")
        tap("I got $40 from Jordan")
        see("Got $40 from Jordan")
        keep("22-one-paid")
        tap("I got $20 from Riley")
        see("Up $60")
        keep("23-result")
        app.navigationBars.buttons.firstMatch.tap()
        see("Enjoy poker night.")
    }

    /// The lock screen and Dynamic Island, while the game runs with $100 and four players.
    private func liveActivity() {
        XCUIDevice.shared.press(.home)
        keep("10-island")
        springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.035)).press(forDuration: 1.2)
        keep("11-island-open")
        XCUIDevice.shared.press(.home)

        XCUIDevice.shared.perform(NSSelectorFromString("pressLockButton"))
        Thread.sleep(forTimeInterval: 2)
        XCUIDevice.shared.press(.home)
        let allow = springboard.buttons["Allow"].firstMatch
        if allow.waitForExistence(timeout: 5) { allow.tap() }
        keep("12-lock-screen")
        let activity = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'In play'")).firstMatch
        XCTAssertTrue(activity.waitForExistence(timeout: 10), "The Live Activity is not on the lock screen")
        XCUIDevice.shared.press(.home)
    }

    func testSplittingADifference() {
        launch("-reset")
        host("Maya")
        tap("Start game")
        add(["Sam", "Jordan"])
        tap("Close")
        tap("Add $20 for Sam")
        see("$80")
        tap("Undo")
        see("$60")
        tap("End game")
        tap("Count chips")
        count("Maya", "35")
        tap("Next")
        app.textFields["Cash-out amount for Sam"].typeText("30")
        tap("Next")
        app.textFields["Cash-out amount for Jordan"].typeText("0")
        tap("Done")
        see("$5 too much")
        keep("30-missing-or-extra")
        tap("Split the $5")
        see("It comes off the winners.")
        keep("31-split")
        tap("Split it")
        see("$5 split. All set.")
        keep("32-split-done")
        tap("See who pays")
        see("$5 count difference split")
        keep("33-split-who-pays")
    }

    func testLargeText() {
        launch("-reset", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL")
        keep("40-large-home")
        tap("Host a game")
        keep("41-large-new-game")
        app.textFields["Your name"].tap()
        app.textFields["Your name"].typeText("Maya\n")
        see("Nobody’s here yet")
        add(["Christopher"])
        tap("Close")
        keep("42-large-room")
        tap("End game")
        tap("Count chips")
        keep("43-large-count")
    }
}
