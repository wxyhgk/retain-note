// swift-tools-version: 5.9

// The RetainNote on an iPad (or an iPhone): the RetainNote running on the author's Mac, opened through its door for other
// devices (设置 › 其他设备访问), paired by its QR code. Open this folder in Xcode, choose a team (Signing), and run it on
// the iPad. See README.md.

import AppleProductTypes
import PackageDescription

let package = Package(
    name: "RetainNote",
    platforms: [.iOS("17.0")],
    products: [
        .iOSApplication(
            name: "RetainNote",
            targets: ["App"],
            bundleIdentifier: "blog.retainnote.ipad",
            displayVersion: "0.1",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.indigo),
            supportedDeviceFamilies: [.pad, .phone],
            supportedInterfaceOrientations: [.portrait, .portraitUpsideDown, .landscapeLeft, .landscapeRight],
            capabilities: [
                .camera(purposeString: "扫 Mac 上 RetainNote 显示的配对二维码。"),
                .localNetwork(purposeString: "连接同一个 Wi-Fi 里那台 Mac 上的 RetainNote。", bonjourServiceTypes: []),
            ]
        ),
    ],
    targets: [
        .executableTarget(name: "App", path: "App", resources: [.process("Assets.xcassets")]),
    ]
)
