# OkHttp optional platform classes (Conscrypt/BouncyCastle/OpenJSSE) are
# referenced but not bundled; R8 must not fail on them.
-dontwarn com.android.org.conscrypt.**
-dontwarn org.apache.harmony.xnet.provider.jsse.**
-dontwarn org.bouncycastle.jsse.**
-dontwarn org.openjsse.**
