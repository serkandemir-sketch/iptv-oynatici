import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Sürüm numarası masaüstü sürümüyle aynı: ../package.json
val webRoot = rootProject.projectDir.parentFile
@Suppress("UNCHECKED_CAST")
val pkgVersion = (JsonSlurper().parse(File(webRoot, "package.json")) as Map<String, Any>)["version"] as String
val (vMaj, vMin, vPat) = pkgVersion.split(".").map { it.toInt() }

android {
    namespace = "com.marcopasa.iptv"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.marcopasa.iptv"
        minSdk = 21
        targetSdk = 34
        versionCode = vMaj * 10000 + vMin * 100 + vPat
        versionName = pkgVersion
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

// Arayüz dosyaları (masaüstüyle aynı) uygulamanın içine kopyalanır
val copyWeb by tasks.registering(Sync::class) {
    from(webRoot) {
        include("index.html", "remote.html", "js/**", "css/**")
        into("www")
    }
    into(layout.buildDirectory.dir("web-assets"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    val media3 = "1.4.1"
    implementation("androidx.media3:media3-exoplayer:$media3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-ui:$media3")
    implementation("androidx.media3:media3-datasource:$media3")
    implementation("androidx.core:core-ktx:1.13.1")
}
