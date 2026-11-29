# Keep kotlinx.serialization generated serializers
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class mu.carfection.pos.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Every @Serializable model whole: PostgREST rows, RPC payloads and the update manifest are read
# by name, and a renamed or stripped field decodes as a silent default, not a crash.
-keep @kotlinx.serialization.Serializable class mu.carfection.pos.** { *; }
# The self-updater. If it broke, no tablet would ever be offered the fix, and nobody would know.
-keep class mu.carfection.pos.core.update.** { *; }
