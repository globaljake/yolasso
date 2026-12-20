// swift-tools-version: 5.10
import PackageDescription

let package = Package(
  name: "HerdLasso",
  platforms: [.macOS(.v14)],
  targets: [
    // Speech to text: transcribe.cpp (MIT), in its makers' ready-made build.
    .binaryTarget(
      name: "TranscribeCpp",
      url: "https://github.com/handy-computer/transcribe.cpp/releases/download/v0.6.0/TranscribeCpp.xcframework.zip",
      checksum: "f28118bb9223a5165319fff039af5ba0c8d645b55840ea9644c7d9ca88363ccd"),
    .executableTarget(
      name: "HerdLasso", dependencies: ["TranscribeCpp"],
      linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]),
  ])
