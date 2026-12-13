pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
// Telefon/tablet uygulaması. TV uygulamasından (android/) tamamen ayrı bir projedir.
// Derlemek için (depo kökünde): android/gradlew -p telefon assembleRelease
rootProject.name = "mimitv-telefon"
include(":app")
