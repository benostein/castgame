# Crash reports with real line numbers.
-keepattributes SourceFile,LineNumberTable

# Ktor asks these whether a desktop debugger is attached. Android doesn't have them, and Ktor copes.
-dontwarn java.lang.management.ManagementFactory
-dontwarn java.lang.management.RuntimeMXBean
