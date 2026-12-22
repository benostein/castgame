plugins {
    id("org.jetbrains.kotlin.jvm")
    id("org.jetbrains.kotlin.plugin.serialization")
}

kotlin {
    jvmToolchain(17)
}

// The tests that check Kotlin and the pages agree read these, so changing one has to run them again.
tasks.test {
    inputs.dir(rootProject.file("web/games"))
    inputs.dir(rootProject.file("web/shared"))
    inputs.dir(rootProject.file("tests/shared"))
    systemProperty("castgame.root", rootDir.path)
}

dependencies {
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
    testImplementation("junit:junit:4.13.2")
}
