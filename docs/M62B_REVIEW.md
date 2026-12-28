# M62-B đầy đủ · Kiểm tra bản ghi EEG

Bản dùng cho nghiên cứu nội bộ. Web và mobile gửi CSV chủ động đến API có đăng nhập. Máy chủ trả về mốc cần xem lại. Đường này không ra lệnh rung, gửi cấp cứu hay ghi kết quả vào bệnh án. Chưa có suy luận độc lập trên Android.

## Cài gói riêng

1. Giải nén M62B-full-f0-server.zip vào thư mục riêng ngoài Git. Kiểm tra SHA256SUMS.txt trước khi dùng. Thư mục gốc có manifest.json và thư mục 0. Giữ kín reference.npy vì đây là đặc trưng tham chiếu từ tập phát triển.
2. Đặt M62B_BUNDLE trỏ tới thư mục vừa giải nén trên máy chạy qEEG. Trên máy phát triển Windows, mặc định dùng %LOCALAPPDATA%/NeuroLink/M62B_private_v1. Cài PyTorch CPU và các gói trong qeeg_service/requirements.txt. Windows dùng native_features.dll đi kèm.
3. Với Linux Docker, dùng docker compose -f docker-compose.yml -f compose.m62b.yml up --build. Đặt M62B_BUNDLE trên máy chủ và cấp quyền đọc cho user qeeg. Dockerfile biên dịch bộ trích đặc trưng tại thời điểm build. Cần kiểm thử độc lập trên Linux trước khi triển khai.
4. Chạy python -m pytest qeeg_service/tests/test_headband_review.py -q. Các ca tích hợp cần dữ liệu trọng số riêng. Nếu thiếu gói hoặc SHA sai, yêu cầu hợp lệ sẽ trả 503. Đường này không chuyển sang Student V2.
5. Giao diện dùng POST /api/qeeg/review-recording. Kiểm tra model trả về đúng M62-B-full-f0 trước khi hiện kết quả.

## Dữ liệu và giới hạn

- Đầu vào 8 kênh 250 Hz, µV, 120–600 giây. Tên cột Fp1, Fp2, F7, F8, P7, P8, O1, O2. T5/T6 được hiểu là P7/P8. Có thể thêm sample hoặc time_s ở đầu để kiểm tra tính liên tục.
- Cấm đổi tên CH1–CH8 khi chưa kiểm tra dây. AF7/AF8 và F7/F8 là hai cặp khác nhau. Không áp phép thay thế dùng trong thử nghiệm lên dữ liệu người dùng.
- Global chấm từ giây 120 rồi mỗi 40 giây. Local có thể đánh dấu trước đó, chính xác đến giây. R62 kiểm tra các đề nghị nhắc lại. Quy tắc B giữ khoảng cách ít nhất 60 giây.
- Thông tin chất lượng mỗi 5 giây dùng lại phần kiểm tra tín hiệu của dự án. Không chạy model M63.3. Bản ghi hoàn toàn không đạt sẽ trả INCOMPLETE. Với bản có đoạn kém, giữ mốc M62-B và đánh dấu để đọc lại. Nếu một khối 40 giây bị bộ trích đặc trưng gốc từ chối, đánh dấu cả khối kém.
- M62-B-full-f0 dùng đúng một bộ gồm 43 mạng và 2 bộ cây. Lựa chọn fold 0 được cố định trước khi kiểm thử thiết bị. Kết quả đánh giá chéo của cả 5 fold không thể gán cho riêng fold 0.
- Kiểm tra trên Windows dùng Python 3.11, torch 2.5.1+cpu, XGBoost 3.2.0, NumPy 2.4.3, SciPy 1.17.1. Cần chạy lại kiểm thử sau khi đổi hệ điều hành hay thư viện.
