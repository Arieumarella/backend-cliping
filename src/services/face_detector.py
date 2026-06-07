import os
os.environ["OPENCV_LOG_LEVEL"] = "FATAL"
import sys
import json
import argparse
import cv2
cv2.ocl.setUseOpenCL(False)

def main():
    parser = argparse.ArgumentParser(description="Mendeteksi koordinat wajah (X) pada video untuk Auto-Reframe.")
    parser.add_argument("--video", required=True, help="Path ke berkas video input.")
    parser.add_argument("--sample_interval", type=float, default=0.2, help="Interval sampling frame dalam detik.")
    args = parser.parse_args()

    video_path = args.video
    if not os.path.exists(video_path):
        print(json.dumps({"error": f"Video file not found: {video_path}"}))
        sys.exit(1)

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        print(json.dumps({"error": f"Could not open video: {video_path}"}))
        sys.exit(1)

    fps = cap.get(cv2.CAP_PROP_FPS)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    w_in = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h_in = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    if fps <= 0 or w_in <= 0 or h_in <= 0:
        print(json.dumps({"error": "Invalid video properties."}))
        cap.release()
        sys.exit(1)

    duration = total_frames / fps

    # Target 9:16 crop width & height (harus genap untuk yuv420p)
    crop_w = int(h_in * 9 / 16)
    if crop_w % 2 != 0:
        crop_w += 1
    crop_w = min(crop_w, w_in)
    crop_h = h_in
    if crop_h % 2 != 0:
        crop_h += 1

    # Load Haar Cascades
    frontal_xml = os.path.join(cv2.data.haarcascades, 'haarcascade_frontalface_default.xml')
    frontal_alt_xml = os.path.join(cv2.data.haarcascades, 'haarcascade_frontalface_alt2.xml')
    profile_xml = os.path.join(cv2.data.haarcascades, 'haarcascade_profileface.xml')
    
    frontal_cascade = cv2.CascadeClassifier(frontal_xml)
    frontal_alt_cascade = cv2.CascadeClassifier(frontal_alt_xml)
    profile_cascade = cv2.CascadeClassifier(profile_xml)

    frame_step = max(1, int(fps * args.sample_interval))
    detections = []

    frame_idx = 0
    last_valid_x = w_in / 2
    while cap.isOpened():
        ret = cap.grab()
        if not ret:
            break
        if frame_idx % frame_step == 0:
            ret, frame = cap.retrieve()
            if not ret:
                break
            t = frame_idx / fps
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            
            # Detect frontal faces
            faces = list(frontal_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(int(h_in*0.1), int(h_in*0.1))))
            
            # If no frontal face, try alternative frontal cascade
            if len(faces) == 0:
                faces = list(frontal_alt_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(int(h_in*0.1), int(h_in*0.1))))
                
            # If still no face, try profile face (bidirectional)
            if len(faces) == 0:
                # 1. Profile face detector on original image
                faces = list(profile_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(int(h_in*0.1), int(h_in*0.1))))
                
                # 2. Profile face detector on flipped image (detects left-facing profiles)
                flipped_gray = cv2.flip(gray, 1)
                flipped_faces = profile_cascade.detectMultiScale(flipped_gray, scaleFactor=1.1, minNeighbors=5, minSize=(int(h_in*0.1), int(h_in*0.1)))
                for (x, y, w, h) in flipped_faces:
                    orig_x = w_in - (x + w)
                    faces.append((orig_x, y, w, h))

            if len(faces) > 0:
                # 1. Filter wajah: singkirkan wajah yang terlalu kecil (kemungkinan false positive / di background)
                largest_area = max(f[2] * f[3] for f in faces)
                # Hanya simpan wajah dengan luas minimal 25% dari wajah terbesar
                valid_faces = [f for f in faces if (f[2] * f[3]) >= largest_area * 0.25]
                
                # 2. Hitung rentang horizontal (span) dari semua wajah valid
                min_x = min(f[0] for f in valid_faces)
                max_x = max(f[0] + f[2] for f in valid_faces)
                
                # 3. Ambil titik tengah jika jarak antar wajah muat dalam crop_w,
                # jika tidak muat (misal 2 host berjauhan), pertahankan kamera pada orang terdekat dari posisi terakhir.
                if max_x - min_x <= crop_w:
                    center_x = (min_x + max_x) / 2
                else:
                    best_face = min(valid_faces, key=lambda f: abs((f[0] + f[2]/2) - last_valid_x))
                    center_x = best_face[0] + best_face[2]/2
                
                # 4. Menerapkan proximity check untuk meredam lompatan yang tidak realistis (rate-limiter)
                dist = abs(center_x - last_valid_x)
                if dist > w_in * 0.25:
                    # Jika pergeseran pusat wajah terlalu ekstrem dalam 0.2 detik (kemungkinan deteksi salah),
                    # batasi pergeseran maksimal per langkah (misal 5% lebar video) agar kamera tidak melompat.
                    center_x = last_valid_x + (w_in * 0.05 if center_x > last_valid_x else -w_in * 0.05)
                
                detections.append((t, center_x))
                last_valid_x = center_x
            else:
                detections.append((t, None))
        frame_idx += 1

    cap.release()

    # Simpan status apakah wajah dideteksi sebelum interpolasi
    raw_has_face = [d[1] is not None for d in detections]

    # 1b. Hitung interval zoom dinamis
    zoom_intervals = []
    valid_indices = [i for i, d in enumerate(detections) if d[1] is not None]
    if valid_indices:
        # State machine untuk menghitung interval zoom
        # fps_sample adalah jumlah sample per detik
        fps_sample = fps / frame_step if frame_step > 0 else 5.0
        cooldown_frames = max(1, int(1.5 * fps_sample)) # Cooldown 1.5 detik
        
        state_zoom = False
        cooldown_counter = 0
        zoom_states = []
        
        for i in range(len(detections)):
            has_face = raw_has_face[i]
            if has_face:
                state_zoom = True
                cooldown_counter = cooldown_frames
            else:
                if cooldown_counter > 0:
                    cooldown_counter -= 1
                if cooldown_counter == 0:
                    state_zoom = False
            zoom_states.append(state_zoom)
            
        # Dapatkan start dan end untuk setiap interval zoom
        temp_intervals = []
        in_interval = False
        start_t = 0.0
        
        for i in range(len(zoom_states)):
            t = detections[i][0]
            state = zoom_states[i]
            
            if state and not in_interval:
                start_t = t
                in_interval = True
            elif not state and in_interval:
                end_t = t
                temp_intervals.append([start_t, end_t])
                in_interval = False
                
        if in_interval:
            temp_intervals.append([start_t, duration])
            
        # Gabungkan interval yang sangat berdekatan (< 1.5 detik)
        merged_intervals = []
        if temp_intervals:
            curr = temp_intervals[0]
            for next_int in temp_intervals[1:]:
                if next_int[0] - curr[1] < 1.5:
                    curr[1] = next_int[1]
                else:
                    merged_intervals.append(curr)
                    curr = next_int
            merged_intervals.append(curr)
            
        # Filter interval yang terlalu singkat (< 1.0 detik)
        for start, end in merged_intervals:
            if end - start >= 1.0:
                zoom_intervals.append([round(start, 2), round(end, 2)])

    # 1. Interpolasi missing values (jika face detection gagal di beberapa frame)
    # Temukan deteksi yang valid
    valid_indices = [i for i, d in enumerate(detections) if d[1] is not None]

    if not valid_indices:
        # Jika tidak ada wajah terdeteksi sama sekali, gunakan tengah layar
        default_x = w_in / 2
        detections = [(d[0], default_x) for d in detections]
    else:
        # Lakukan interpolasi
        for i in range(len(detections)):
            if detections[i][1] is None:
                # Cari tetangga terdekat
                prev_indices = [idx for idx in valid_indices if idx < i]
                next_indices = [idx for idx in valid_indices if idx > i]
                
                if prev_indices and next_indices:
                    p_idx = prev_indices[-1]
                    n_idx = next_indices[0]
                    t_prev, x_prev = detections[p_idx]
                    t_next, x_next = detections[n_idx]
                    t_curr = detections[i][0]
                    # Interpolasi linier
                    interp_x = x_prev + (x_next - x_prev) * (t_curr - t_prev) / (t_next - t_prev)
                    detections[i] = (t_curr, interp_x)
                elif prev_indices:
                    detections[i] = (detections[i][0], detections[prev_indices[-1]][1])
                elif next_indices:
                    detections[i] = (detections[i][0], detections[next_indices[0]][1])

    # 2. Smoothing (Moving Average) dengan window lebih besar (3.0 detik) agar panning sangat halus
    smoothed = []
    window_sec = 3.0  # Meningkatkan dari 2.0 ke 3.0 detik
    for i in range(len(detections)):
        t_curr, _ = detections[i]
        # Kumpulkan nilai di dalam window
        in_window = [d[1] for d in detections if abs(d[0] - t_curr) <= window_sec]
        avg_x = sum(in_window) / len(in_window)
        smoothed.append((t_curr, avg_x))

    # 3. Bounding & Clamping agar area crop tidak keluar batas frame video
    min_x = crop_w / 2
    max_x = w_in - (crop_w / 2)
    clamped = []
    for t, x in smoothed:
        cx = max(min_x, min(max_x, x))
        clamped.append((t, cx))

    # 4. Penyederhanaan data dengan Hysteresis / Deadband toleransi diam
    # Kita biarkan kamera diam jika pergerakan wajah kecil (di bawah 30 pixel)
    # Ini mencegah kamera bergetar ketika pembicara sedikit menggerakkan kepala.
    simplified = [clamped[0]]
    last_cam_x = clamped[0][1]
    deadband = 30.0  # Meningkatkan dari 18 ke 30 pixel deadband toleransi diam
    
    for i in range(1, len(clamped) - 1):
        t, x = clamped[i]
        if abs(x - last_cam_x) > deadband:
            last_cam_x = x
            simplified.append((t, x))
            
    simplified.append(clamped[-1])

    # 4b. Jika masih terlalu banyak segmen (ekspresi FFmpeg terlalu panjang), perbesar deadband secara adaptif
    MAX_SEGMENTS = 60
    if len(simplified) > MAX_SEGMENTS:
        # Hitung total pergerakan untuk estimasi deadband baru
        total_movement = sum(abs(simplified[i+1][1] - simplified[i][1]) for i in range(len(simplified)-1))
        # Target pergerakan rata-rata per segmen ~ total_movement / MAX_SEGMENTS
        target_avg_move = total_movement / MAX_SEGMENTS if total_movement > 0 else 1
        new_deadband = max(deadband, target_avg_move * 0.8)
        
        re_simplified = [clamped[0]]
        last_cam_x = clamped[0][1]
        for i in range(1, len(clamped) - 1):
            t, x = clamped[i]
            if abs(x - last_cam_x) > new_deadband:
                last_cam_x = x
                re_simplified.append((t, x))
        re_simplified.append(clamped[-1])
        
        # Jika masih kelebihan, force sampling seragam
        if len(re_simplified) > MAX_SEGMENTS:
            step = max(1, len(clamped) // MAX_SEGMENTS)
            re_simplified = [clamped[0]]
            for i in range(step, len(clamped) - 1, step):
                re_simplified.append(clamped[i])
            re_simplified.append(clamped[-1])
        
        simplified = re_simplified

    # 5. Bangun ekspresi FFmpeg Crop secara flat (tanpa nesting) untuk menghindari batas stack FFmpeg
    expr_parts = []
    for idx in range(len(simplified) - 1):
        t_curr, x_curr = simplified[idx]
        t_next, x_next = simplified[idx+1]
        
        left_curr = x_curr - crop_w / 2
        left_next = x_next - crop_w / 2
        
        diff_t = t_next - t_curr
        if diff_t <= 0.001:
            continue
            
        slope = (left_next - left_curr) / diff_t
        if slope >= 0:
            segment_expr = f"({left_curr:.2f}+{slope:.4f}*(t-{t_curr:.3f}))"
        else:
            segment_expr = f"({left_curr:.2f}-{abs(slope):.4f}*(t-{t_curr:.3f}))"
            
        part = f"gte(t,{t_curr:.3f})*lt(t,{t_next:.3f})*{segment_expr}"
        expr_parts.append(part)
        
    # Tambahkan bagian terakhir (t >= t_last)
    t_last, x_last = simplified[-1]
    left_last = x_last - crop_w / 2
    expr_parts.append(f"gte(t,{t_last:.3f})*({left_last:.2f})")
    
    crop_x_expr = "+".join(expr_parts)
    
    # Jika ekspresi terlalu panjang (>10000 chars), fallback: beri sinyal error agar pipeline pakai center-crop
    if len(crop_x_expr) > 10000:
        print(json.dumps({"error": f"Expression too long ({len(crop_x_expr)} chars), fallback to center-crop"}))
        sys.exit(0)

    # Tambahkan pembungkus ke dalam format filter FFmpeg
    # crop=w:h:x:y
    ffmpeg_filter = f"crop={crop_w}:{crop_h}:'{crop_x_expr}':0"

    # Kembalikan output JSON
    output_data = {
        "crop_w": crop_w,
        "crop_h": crop_h,
        "w_in": w_in,
        "h_in": h_in,
        "duration": duration,
        "ffmpeg_filter": ffmpeg_filter,
        "zoom_intervals": zoom_intervals,
        "keypoints": [{"t": round(t, 2), "x": round(x, 1)} for t, x in simplified]
    }

    print(json.dumps(output_data))

if __name__ == "__main__":
    main()
