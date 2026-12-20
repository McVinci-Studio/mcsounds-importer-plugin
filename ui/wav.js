'use strict';

(function (exports) {
    // Resolve snaps clips to whole frames, so a 20 ms click could end up with no length
    // at all. Padding with silence keeps every sound at least two frames long at 24 fps.
    const MIN_SECONDS = 0.1;

    /** Encodes one Float32Array per channel as a 16-bit PCM WAV file. */
    function encodeWav(channels, sampleRate) {
        const channelCount = channels.length;
        const sourceFrames = channels[0].length;
        const frames = Math.max(sourceFrames, Math.ceil(sampleRate * MIN_SECONDS));
        const blockAlign = channelCount * 2;
        const dataSize = frames * blockAlign;

        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);
        const text = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
        text(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        text(8, 'WAVEfmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, channelCount, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * blockAlign, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, 16, true);
        text(36, 'data');
        view.setUint32(40, dataSize, true);

        for (let c = 0; c < channelCount; c++) {
            for (let i = 0; i < sourceFrames; i++) {
                const value = Math.max(-1, Math.min(1, channels[c][i]));
                view.setInt16(44 + i * blockAlign + c * 2, Math.round(value * 32767), true);
            }
        }
        return new Uint8Array(buffer);
    }

    exports.encodeWav = encodeWav;
})(typeof module === 'undefined' ? (window.wav = {}) : module.exports);
