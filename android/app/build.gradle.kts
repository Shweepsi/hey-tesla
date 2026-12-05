plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appKey: String = System.getenv("APP_KEY") ?: ""
val keystorePath: String? = System.getenv("KEYSTORE_PATH")

android {
    namespace = "fr.cancelotti.heytesla"
    compileSdk = 35

    defaultConfig {
        applicationId = "fr.cancelotti.heytesla"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = "1.0"
        buildConfigField("String", "BASE_URL", "\"https://tesla.cancelotti.fr\"")
        buildConfigField("String", "APP_KEY", "\"$appKey\"")
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

tasks.register("checkAppKey") {
    doFirst { if (appKey.isBlank()) throw GradleException("APP_KEY manquant : l'APK ne pourrait pas se connecter.") }
}
tasks.matching { it.name == "assembleRelease" }.configureEach { dependsOn("checkAppKey") }
