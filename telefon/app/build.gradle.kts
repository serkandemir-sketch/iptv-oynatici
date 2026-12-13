import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Sürüm numarası masaüstü ve TV sürümüyle aynı: ../package.json
// (-PmimiVersion=0.0.1 yalnızca otomatik güncelleme denemesi için kullanılır)
val webRoot = rootProject.projectDir.parentFile
@Suppress("UNCHECKED_CAST")
val pkgVersion = (findProperty("mimiVersion") as String?)
    ?: (JsonSlurper().parse(File(webRoot, "package.json")) as Map<String, Any>)["version"] as String
val (vMaj, vMin, vPat) = pkgVersion.split(".").map { it.toInt() }

android {
    namespace = "com.marcopasa.mimitv"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.marcopasa.mimitv"
        minSdk = 23
        targetSdk = 34
        versionCode = vMaj * 10000 + vMin * 100 + vPat
        versionName = pkgVersion
        // x86_64 yalnızca bilgisayardaki sanal telefon (deneme) ve bazı Chromebook'lar içindir
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
    }
    signingConfigs {
        create("release") {
            val ks = System.getenv("ANDROID_KEYSTORE_FILE")
            if (ks != null && File(ks).exists()) {
                storeFile = File(ks)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "iptv"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = if (System.getenv("ANDROID_KEYSTORE_FILE") != null) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    lint { checkReleaseBuilds = false; abortOnError = false }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web-assets"))
}

// Arayüz dosyaları (bilgisayar, TV ve iPhone ile aynı) uygulamanın içine kopyalanır
val copyWeb by tasks.registering(Sync::class) {
    from(webRoot) {
        include("index.html", "js/**", "css/**")
        into("www")
    }
    into(layout.buildDirectory.dir("web-assets"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    val media3 = "1.6.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    implementation("androidx.media3:media3-datasource:$media3")
    // Telefonun çalamadığı sesler (MP2, AC-3, E-AC-3, DTS…) için FFmpeg ses çözücüsü (GPL 3.0)
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:$media3+2")
    implementation("androidx.core:core-ktx:1.13.1")
}
