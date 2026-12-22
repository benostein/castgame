plugins {
    id("org.jetbrains.kotlin.jvm")
    application
}

kotlin {
    jvmToolchain(17)
}

application {
    mainClass.set("com.castgame.server.DevServerKt")
}

// Run from the repo root so the dev server finds web/.
tasks.named<JavaExec>("run") {
    workingDir = rootDir
}

// The moments in the Play Store images. See store/README.md.
tasks.register<JavaExec>("storeStates") {
    classpath = sourceSets.test.get().runtimeClasspath
    mainClass.set("com.castgame.server.StoreStatesKt")
    workingDir = rootDir
}

// Tests read these, so changing one has to run them again.
tasks.test {
    inputs.dir(rootProject.file("web/games"))
    inputs.file(rootProject.file("web/tv/tv.js"))
    inputs.file(rootProject.file("docs/game-icons.md"))
    systemProperty("castgame.root", rootDir.path)
}

dependencies {
    val ktor = "3.2.3"
    api(project(":engine"))
    implementation("io.ktor:ktor-server-core:$ktor")
    implementation("io.ktor:ktor-server-cio:$ktor")
    implementation("io.ktor:ktor-server-websockets:$ktor")
    runtimeOnly("org.slf4j:slf4j-nop:2.0.17")

    testImplementation("junit:junit:4.13.2")
    testImplementation("io.ktor:ktor-client-cio:$ktor")
    testImplementation("io.ktor:ktor-client-websockets:$ktor")
}
