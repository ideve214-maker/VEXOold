import java.io.File
import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Explicit opt-in only. Never load signing material for ordinary builds.
val useVexoReleaseKey = providers.gradleProperty("vexoReleaseSigning")
    .map { it.toBooleanStrict() }.getOrElse(false)

android {
    namespace = "app.nova.client"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_11.toString()
    }

    defaultConfig {
        applicationId = "app.nova.client"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    if (useVexoReleaseKey) {
        val config = rootProject.file("key.properties")
        check(config.isFile) { "Missing local android/key.properties" }
        val values = Properties().apply { config.inputStream().use { load(it) } }
        fun required(name: String): String =
            values.getProperty(name)?.takeIf { it.isNotBlank() }
                ?: error("Missing release signing field: $name")
        val keyFile = File(required("storeFile"))
        check(keyFile.isAbsolute && keyFile.isFile) { "Expected absolute release keystore path" }
        signingConfigs.create("vexoRelease") {
            storeFile = keyFile
            keyAlias = required("keyAlias")
            storePassword = required("storePassword")
            keyPassword = required("keyPassword")
        }
    }

    buildTypes {
        release {
            // Preserve local flutter run --release. Never distribute the debug-signed build.
            signingConfig = signingConfigs.getByName(if (useVexoReleaseKey) "vexoRelease" else "debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

flutter {
    source = "../.."
}

dependencies { coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4") }

// VEXO stage5. AGP already packages src/main/jniLibs/<abi>/libvexo_olm_bridge.so.
if (providers.gradleProperty("verifyVexoOlm").orNull == "true") {
    listOf("arm64-v8a","armeabi-v7a","x86_64").forEach { abi ->
        check(file("src/main/jniLibs/$abi/libvexo_olm_bridge.so").isFile) { "Missing Olm library for $abi" }
    }
}
