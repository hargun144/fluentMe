/* wavEncoder.js
   Browser WAV encoder utility
   Resamples audio channel data to 16kHz mono PCM WAV format for clean Speech-to-Text and HuggingFace ML inference.
*/

window.WavEncoder = {
  /**
   * Encodes audio buffer or channel array into a 16kHz 16-bit Mono WAV Blob.
   * @param {AudioBuffer|Float32Array} audioData 
   * @param {number} originalSampleRate 
   * @returns {Promise<Blob>}
   */
  async encodeToWavBlob(audioData, originalSampleRate = 44100) {
    let floatSamples;
    let inputSampleRate = originalSampleRate;

    if (audioData instanceof AudioBuffer) {
      inputSampleRate = audioData.sampleRate;
      floatSamples = audioData.getChannelData(0); // Take mono/left channel
    } else if (audioData instanceof Float32Array) {
      floatSamples = audioData;
    } else if (Array.isArray(audioData)) {
      floatSamples = new Float32Array(audioData);
    } else {
      throw new Error("Invalid audio data type for WavEncoder");
    }

    const targetSampleRate = 16000;
    const resampledSamples = this.resampleTo16kHz(floatSamples, inputSampleRate, targetSampleRate);

    // Convert Float32 [-1.0, 1.0] to Int16 [-32768, 32767]
    const pcm16Buffer = new Int16Array(resampledSamples.length);
    for (let i = 0; i < resampledSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, resampledSamples[i]));
      pcm16Buffer[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }

    // Build 44-byte WAV header
    const wavBuffer = new ArrayBuffer(44 + pcm16Buffer.length * 2);
    const view = new DataView(wavBuffer);

    /* RIFF identifier */
    this.writeString(view, 0, 'RIFF');
    /* RIFF chunk size */
    view.setUint32(4, 36 + pcm16Buffer.length * 2, true);
    /* RIFF format */
    this.writeString(view, 8, 'WAVE');
    /* Subchunk1 ID ("fmt ") */
    this.writeString(view, 12, 'fmt ');
    /* Subchunk1 size (16 for PCM) */
    view.setUint32(16, 16, true);
    /* Audio format (1 = PCM) */
    view.setUint16(20, 1, true);
    /* Num channels (1 = Mono) */
    view.setUint16(22, 1, true);
    /* Sample rate (16000) */
    view.setUint32(24, targetSampleRate, true);
    /* Byte rate (SampleRate * NumChannels * BitsPerSample/8) */
    view.setUint32(28, targetSampleRate * 2, true);
    /* Block align (NumChannels * BitsPerSample/8) */
    view.setUint16(32, 2, true);
    /* Bits per sample (16) */
    view.setUint16(34, 16, true);
    /* Subchunk2 ID ("data") */
    this.writeString(view, 36, 'data');
    /* Subchunk2 size */
    view.setUint32(40, pcm16Buffer.length * 2, true);

    // Write PCM audio samples
    const pcmByteView = new Uint8Array(wavBuffer, 44);
    pcmByteView.set(new Uint8Array(pcm16Buffer.buffer));

    return new Blob([wavBuffer], { type: 'audio/wav' });
  },

  resampleTo16kHz(samples, fromRate, toRate = 16000) {
    if (fromRate === toRate) return samples;
    const ratio = fromRate / toRate;
    const newLength = Math.round(samples.length / ratio);
    const result = new Float32Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const origIndex = i * ratio;
      const index1 = Math.floor(origIndex);
      const index2 = Math.min(index1 + 1, samples.length - 1);
      const fraction = origIndex - index1;
      result[i] = samples[index1] + fraction * (samples[index2] - samples[index1]);
    }
    return result;
  },

  writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }
};
