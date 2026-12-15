package com.school.aitrafficlight.util

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/**
 * 원본 웹 프론트엔드의 Tone.js 효과음('띵동' 신호 변경음, 타이머 종료 차임벨)을
 * 외부 오디오 파일 없이 순수 사인파 합성으로 동일하게 재생합니다.
 */
object ChimePlayer {

    private const val SAMPLE_RATE = 44100

    fun playLightChangeChime() {
        CoroutineScope(Dispatchers.Default).launch {
            playSequence(
                listOf(
                    NoteSpec(659.25, 0.0, 0.30, 0.35),   // E5 ('띵')
                    NoteSpec(523.25, 0.15, 0.40, 0.35)   // C5 ('동')
                )
            )
        }
    }

    fun playTimeUpChime() {
        CoroutineScope(Dispatchers.Default).launch {
            playSequence(
                listOf(
                    NoteSpec(523.25, 0.0, 0.55, 0.32),   // C5
                    NoteSpec(659.25, 0.28, 0.55, 0.32),  // E5
                    NoteSpec(783.99, 0.56, 0.55, 0.32),  // G5
                    NoteSpec(1046.50, 0.84, 1.10, 0.38)  // C6
                )
            )
        }
    }

    private data class NoteSpec(
        val freqHz: Double,
        val startSec: Double,
        val durationSec: Double,
        val amplitude: Double
    )

    private fun playSequence(notes: List<NoteSpec>) {
        try {
            val totalSec = notes.maxOf { it.startSec + it.durationSec }
            val numSamples = (totalSec * SAMPLE_RATE).toInt()
            val pcm = ShortArray(numSamples)

            for (i in 0 until numSamples) {
                val t = i.toDouble() / SAMPLE_RATE
                var sample = 0.0
                for (n in notes) {
                    val localT = t - n.startSec
                    if (localT >= 0.0 && localT <= n.durationSec) {
                        val attack = (localT / 0.015).coerceAtMost(1.0)
                        val decay = exp(-4.0 * localT / n.durationSec)
                        sample += sin(2.0 * PI * n.freqHz * localT) * n.amplitude * attack * decay
                    }
                }
                val clamped = sample.coerceIn(-1.0, 1.0)
                pcm[i] = (clamped * Short.MAX_VALUE).toInt().toShort()
            }

            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(pcm.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()

            track.write(pcm, 0, pcm.size)
            track.play()

            Thread.sleep((totalSec * 1000).toLong() + 150L)
            track.stop()
            track.release()
        } catch (_: Exception) {
            // 오디오 장치가 음소거/비활성화되어도 앱 동작에는 영향 없음
        }
    }
}
