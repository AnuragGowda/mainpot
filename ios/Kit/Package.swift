// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "MainpotKit",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "MainpotKit", targets: ["MainpotKit"])],
    targets: [
        .target(name: "MainpotKit"),
        .testTarget(name: "MainpotKitTests", dependencies: ["MainpotKit"]),
    ]
)
