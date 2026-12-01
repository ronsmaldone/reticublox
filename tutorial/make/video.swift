// Builds the tutorial video from manifest.json: stills with a slow zoom, crossfades, an orbit clip,
// caption bars, title cards, and the narration. Usage: video manifest.json out.mp4
import AppKit
import AVFoundation
import CoreGraphics
import ImageIO

struct Scene: Decodable { let id: String; let caption: String; let image: String; let frames: String?; let hold: Bool?; let audio: String; let start: Double; let audioStart: Double; let duration: Double; let title: Bool }
struct Manifest: Decodable { let width: Int; let height: Int; let fps: Int; let scenes: [Scene]; let total: Double }

let args = CommandLine.arguments
let man = try! JSONDecoder().decode(Manifest.self, from: Data(contentsOf: URL(fileURLWithPath: args[1])))
let outURL = URL(fileURLWithPath: args[2])
let W = man.width, H = man.height, FPS = man.fps
let tmpVideo = outURL.deletingLastPathComponent().appendingPathComponent("video-only.mov")
try? FileManager.default.removeItem(at: tmpVideo); try? FileManager.default.removeItem(at: outURL)

func load(_ path: String) -> CGImage {
    let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil)!
    return CGImageSourceCreateImageAtIndex(src, 0, nil)!
}
var cache: [String: CGImage] = [:]
func image(_ path: String) -> CGImage {
    if let c = cache[path] { return c }
    if cache.count > 6 { cache.removeAll() }
    let i = load(path); cache[path] = i; return i
}
func orbitFrames(_ dir: String) -> [String] {
    (try! FileManager.default.contentsOfDirectory(atPath: dir)).filter { $0.hasSuffix(".jpg") }.sorted().map { dir + "/" + $0 }
}
var orbitCache: [String: [String]] = [:]

// the picture of scene s at local time lt (seconds into the scene)
func sceneImage(_ s: Scene, _ lt: Double) -> CGImage {
    if let d = s.frames {
        let fr = orbitCache[d] ?? orbitFrames(d); orbitCache[d] = fr
        let n = fr.count
        if s.hold == true { return image(fr[min(n - 1, Int(lt * 15))]) } // a clip: play once, then hold the last frame
        let k = Int(lt * 15) % (2 * n - 2)
        return image(fr[k < n ? k : 2 * n - 2 - k])
    }
    return image(s.image)
}
func drawScene(_ ctx: CGContext, _ s: Scene, _ lt: Double, alpha: CGFloat) {
    let img = sceneImage(s, lt)
    let p = min(1, max(0, lt / s.duration))
    let z = 1.0 + 0.0 * p   // stills hold still: sharp text, small file
    let w = Double(W) * z, h = Double(H) * z
    ctx.saveGState(); ctx.setAlpha(alpha)
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: (Double(W) - w) / 2, y: (Double(H) - h) / 2, width: w, height: h))
    ctx.restoreGState()
}
func text(_ s: String, size: CGFloat, weight: NSFont.Weight, color: NSColor) -> NSAttributedString {
    NSAttributedString(string: s, attributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color])
}
func drawOverlay(_ ctx: CGContext, _ s: Scene, _ lt: Double) {
    let g = NSGraphicsContext(cgContext: ctx, flipped: false)
    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = g
    let fadeIn = CGFloat(min(1, lt / 0.6))
    if s.title {
        ctx.setFillColor(CGColor(red: 0.06, green: 0.09, blue: 0.16, alpha: 0.9 * fadeIn)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
        let lines: [(String, CGFloat, NSFont.Weight, NSColor)] = s.id.hasPrefix("01")
            ? [("⬡ Reticublox", 120, .bold, .white), ("Magnetic, 3D-printable models of MOFs and COFs", 46, .medium, NSColor(white: 0.92, alpha: 1)),
               ("A tutorial for students and teachers", 36, .regular, NSColor(red: 0.98, green: 0.6, blue: 0.3, alpha: 1))]
            : [("Have fun building!", 104, .bold, .white), ("Website: ronsmaldone.github.io/reticublox", 40, .medium, NSColor(white: 0.92, alpha: 1)),
               ("Mac app: github.com/ronsmaldone/reticublox/releases", 40, .medium, NSColor(white: 0.92, alpha: 1)),
               ("Written tutorial with classroom activities on the website", 32, .regular, NSColor(red: 0.98, green: 0.6, blue: 0.3, alpha: 1))]
        var y = Double(H) / 2 + 150
        for (str, size, wt, col) in lines {
            let a = text(str, size: size, weight: wt, color: col.withAlphaComponent(fadeIn)), sz = a.size()
            a.draw(at: NSPoint(x: (Double(W) - sz.width) / 2, y: y - sz.height / 2)); y -= Double(size) * 1.55 + 18
        }
    } else {
        // caption bar
        let bh: CGFloat = 92
        ctx.setFillColor(CGColor(red: 0.07, green: 0.09, blue: 0.15, alpha: 0.86)); ctx.fill(CGRect(x: 0, y: 0, width: CGFloat(W), height: bh))
        ctx.setFillColor(CGColor(red: 0.976, green: 0.451, blue: 0.086, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: 14, height: bh))
        let a = text(s.caption, size: 42, weight: .semibold, color: .white)
        a.draw(at: NSPoint(x: 48, y: (Double(bh) - a.size().height) / 2))
        let brand = text("Reticublox tutorial", size: 26, weight: .regular, color: NSColor(white: 0.75, alpha: 1))
        brand.draw(at: NSPoint(x: Double(W) - brand.size().width - 40, y: (Double(bh) - brand.size().height) / 2))
    }
    NSGraphicsContext.restoreGraphicsState()
}

// ---------- write the picture track ----------
let writer = try! AVAssetWriter(outputURL: tmpVideo, fileType: .mov)
let vin = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 1_800_000, AVVideoMaxKeyFrameIntervalKey: 150, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]])
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: vin, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
writer.add(vin); writer.startWriting(); writer.startSession(atSourceTime: .zero)
let nFrames = Int(man.total * Double(FPS))
let xf = 0.5
for f in 0..<nFrames {
    let t = Double(f) / Double(FPS)
    guard let i = man.scenes.lastIndex(where: { $0.start <= t }) else { continue }
    let s = man.scenes[i], lt = t - s.start
    while !vin.isReadyForMoreMediaData { usleep(2000) }
    var pb: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    CVPixelBufferLockBaseAddress(pb!, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(pb!), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(pb!),
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.setFillColor(CGColor(gray: 1, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H))
    if i > 0 && lt < xf {
        let p = man.scenes[i - 1]
        drawScene(ctx, p, p.duration + lt, alpha: 1)
        drawScene(ctx, s, lt, alpha: CGFloat(lt / xf))
    } else { drawScene(ctx, s, lt, alpha: 1) }
    // fade from/to black at the very start and end
    drawOverlay(ctx, s, lt)
    let edge = min(t, man.total - t)
    if edge < 0.8 { ctx.setFillColor(CGColor(gray: 0, alpha: CGFloat(1 - edge / 0.8))); ctx.fill(CGRect(x: 0, y: 0, width: W, height: H)) }
    CVPixelBufferUnlockBaseAddress(pb!, [])
    adaptor.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(f), timescale: CMTimeScale(FPS)))
    if f % 900 == 0 { print("frame \(f)/\(nFrames)"); fflush(stdout) }
}
vin.markAsFinished()
let sem = DispatchSemaphore(value: 0)
writer.finishWriting { sem.signal() }; sem.wait()
if writer.status != .completed { print("writer failed: \(String(describing: writer.error))"); exit(1) }

// ---------- narration: one audio file with every scene's voice at its start time ----------
let rate = 22050.0
let fmtF = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false)!
let totalFrames = AVAudioFrameCount(man.total * rate)
let mix = AVAudioPCMBuffer(pcmFormat: fmtF, frameCapacity: totalFrames)!; mix.frameLength = totalFrames
for k in 0..<Int(totalFrames) { mix.floatChannelData![0][k] = 0 }
for s in man.scenes {
    let f = try! AVAudioFile(forReading: URL(fileURLWithPath: s.audio), commonFormat: .pcmFormatFloat32, interleaved: false)
    precondition(f.processingFormat.sampleRate == rate)
    let b = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length))!; try! f.read(into: b)
    let off = Int(s.audioStart * rate)
    for k in 0..<Int(b.frameLength) where off + k < Int(totalFrames) { mix.floatChannelData![0][off + k] = b.floatChannelData![0][k] }
}
let wavURL = outURL.deletingLastPathComponent().appendingPathComponent("narration.caf")
try? FileManager.default.removeItem(at: wavURL)
do { let wf = try AVAudioFile(forWriting: wavURL, settings: fmtF.settings, commonFormat: .pcmFormatFloat32, interleaved: false); try wf.write(from: mix) }

// ---------- mux: copy the picture track as is, encode the narration as AAC ----------
let vAsset = AVURLAsset(url: tmpVideo), aAsset = AVURLAsset(url: wavURL)
let reader = try! AVAssetReader(asset: vAsset), areader = try! AVAssetReader(asset: aAsset)
let vTrack = vAsset.tracks(withMediaType: .video)[0]
let vout = AVAssetReaderTrackOutput(track: vTrack, outputSettings: nil); reader.add(vout)
let aout = AVAssetReaderTrackOutput(track: aAsset.tracks(withMediaType: .audio)[0], outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false]); areader.add(aout)
let mw = try! AVAssetWriter(outputURL: outURL, fileType: .mp4)
mw.shouldOptimizeForNetworkUse = true
let vpass = AVAssetWriterInput(mediaType: .video, outputSettings: nil, sourceFormatHint: (vTrack.formatDescriptions[0] as! CMFormatDescription))
let aenc = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: rate, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64000])
mw.add(vpass); mw.add(aenc)
reader.startReading(); areader.startReading(); mw.startWriting(); mw.startSession(atSourceTime: .zero)
let group = DispatchGroup()
for (inp, out, q) in [(vpass, vout, "v"), (aenc, aout, "a")] {
    group.enter()
    inp.requestMediaDataWhenReady(on: DispatchQueue(label: q)) {
        while inp.isReadyForMoreMediaData {
            if let sb = out.copyNextSampleBuffer() { inp.append(sb) } else { inp.markAsFinished(); group.leave(); break }
        }
    }
}
group.wait()
mw.finishWriting { sem.signal() }; sem.wait()
if mw.status != .completed { print("mux failed: \(String(describing: mw.error))"); exit(1) }
try? FileManager.default.removeItem(at: tmpVideo); try? FileManager.default.removeItem(at: wavURL)
print("done \(outURL.path)")
