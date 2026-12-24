plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val receiverAppId: String = (project.findProperty("castgame.receiverAppId") as String?) ?: "CC1AD845"

// The player pages are served from the APK's assets, under web/. dev/ is for trying things on
// the laptop server only, and only the TV shows Far Flung's flags.
val webAssets = tasks.register<Sync>("webAssets") {
    from(rootProject.file("web")) { exclude("tv/**", "dev/**", "games/farflung/flags/**") }
    into(layout.buildDirectory.dir("webAssets/web"))
}

android {
    namespace = "com.castgame"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.benostein.castgame"
        minSdk = 28
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "CAST_APP_ID", "\"$receiverAppId\"")
    }

    // Upload key for Play. Paths and passwords come from env vars so nothing
    // secret lives in the repo. Without them, release builds are unsigned.
    val keystorePath = System.getenv("CASTGAME_KEYSTORE")
    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("CASTGAME_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("CASTGAME_KEY_ALIAS") ?: "upload"
                keyPassword = System.getenv("CASTGAME_KEY_PASSWORD")
                    ?: System.getenv("CASTGAME_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("webAssets"))

    packaging {
        resources.excludes += setOf("META-INF/INDEX.LIST", "META-INF/io.netty.versions.properties", "META-INF/{AL2.0,LGPL2.1}")
    }
}

tasks.named("preBuild") {
    dependsOn(webAssets)
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation(project(":server"))

    val composeBom = platform("androidx.compose:compose-bom:2025.09.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.2")

    implementation("com.google.android.gms:play-services-cast-framework:22.1.0")
    implementation("androidx.mediarouter:mediarouter:1.8.1")

    // Draws the join code on the host's phone.
    implementation("com.google.zxing:core:3.5.3")

    testImplementation("junit:junit:4.13.2")
}
