# NeuroLink · Kiểm tra bản ghi 8 kênh

Mở **EEG → AI 8 kênh** trên web hoặc app. Trên web có thể đi thẳng tới `/eeg-hub?tab=review` sau khi đăng nhập. Cả hai vai trò dùng chung dịch vụ suy luận trên server. Đây là công cụ nghiên cứu để tìm đoạn cần xem lại. Chưa có kiểm định lâm sàng hay xác nhận khả năng phát hiện đột quỵ trên headband.

[Ảnh web](review-web.png) · [Ảnh mobile](review-mobile.png) · Ảnh chụp thành phần giao diện với tín hiệu giả lập, không chứa bản ghi người dùng.

## Thử một bản ghi

1. Chọn CSV UTF-8 phân cách bằng dấu phẩy, số thập phân dùng dấu chấm. Tín hiệu liên tục 250 Hz, đơn vị µV, từ 120 đến 600 giây, tối đa 12 MiB. Giới hạn này áp dụng riêng cho phiên bản tải thủ công.
2. Ví dụ dòng đầu là `sample,Fp1,Fp2,F7,F8,P7,P8,O1,O2`. Đổi thứ tự 8 cột theo dây thực tế nếu cần. Hỗ trợ T5/T6 tương ứng P7/P8. Không suy đoán CH1–CH8 và không thay AF7/AF8 cho F7/F8. Phải đối chiếu thiết bị, vị trí điện cực, tham chiếu và hệ số đổi sang µV trước khi dùng.
3. Cột đầu tùy chọn là `sample` tăng 1 mỗi dòng hoặc `time_s` tăng 0,004 giây. Khi chỉ có 8 cột, trình đọc báo chưa xác minh được mất mẫu. Máy chủ không thể kiểm chứng tần số lấy mẫu từ số thứ tự hay đơn vị từ giá trị số.
4. Xác nhận đã bỏ thông tin nhận diện và có quyền gửi tệp. Chọn **Phân tích bản ghi**. Dịch vụ đọc trực tiếp trong bộ nhớ. Luồng này không tạo hồ sơ, ghi mẫu huấn luyện hay gọi cấp cứu.
5. Xem thời lượng đạt chất lượng, mốc AI đánh dấu và mở **Xem sóng gốc 8 kênh**. Mỗi khung 5 giây được vẽ từ CSV tại máy người dùng. Chỉ khi hiển thị mới trừ trung bình từng kênh và dùng cùng thang biên độ trong khung. Mốc đánh dấu là thời điểm thuật toán ra quyết định. Cửa sổ đang hiển thị có thể chỉ là một phần dữ liệu dùng cho quyết định đó.
6. Có thể tải JSON gồm mã model, số mẫu, cách kiểm tra trục thời gian, cờ chất lượng từng đoạn, trạng thái và mốc đánh dấu. Báo cáo không kèm sóng. Giữ bản CSV gốc nếu cần đối chiếu.

## Thành phần bàn giao

- Web và mobile dùng `shared/RecordingReview.tsx`. Đường dẫn mới yêu cầu HTTPS ngoài localhost. App native cần đặt URL máy chủ HTTPS tại màn hình đăng nhập. Cấu hình HTTP mạng nội bộ cũ sẽ bị chặn trên đường dẫn này.
- Express nhận `POST /api/qeeg/review-recording`, multipart một trường `recording`. Có kiểm tra phiên, CSRF, giới hạn lưu lượng, kích thước và số job. Express chỉ chuyển thân CSV tới FastAPI nội bộ với `X-Qeeg-Internal-Token`. Dịch vụ không trả điểm thay thế khi model lỗi. Cần đặt cùng `QEEG_INTERNAL_TOKEN` trên hai dịch vụ và `QEEG_SERVICE_URL` trỏ tới FastAPI.
- M63.3 Student V2, fold 0, hai seed 6501 và 6502. Trọng số INT8 được giải nén sang FP32 khi khởi tạo CPU. Hai tệp NPZ trong `qeeg_service/models` được kiểm SHA-256 ở `src/headband_review.py`. M62-B đầy đủ còn phụ thuộc kết quả trung gian của pipeline nghiên cứu. Không gán chỉ số M62-B cho bản này.
- Local xét theo bước 5 giây, Global chấm lần đầu ở 120 giây và sau đó mỗi 40 giây. Cờ chất lượng dùng theo từng bước 5 giây. Đoạn không đạt không phát mốc ở bước đó, nhưng có thể ảnh hưởng lịch sử Global. Giao diện báo riêng phần dư chưa đủ 5 giây. `REVIEW` có mốc cần xem, `INCOMPLETE` có đoạn kém chất lượng mà không có mốc, `NO_MARK` chưa có mốc trên các đoạn trọn vẹn. Không có trạng thái nào loại trừ bệnh.
- Luồng qEEG cũ vẫn riêng biệt. Nút lưu lịch sử của bệnh nhân trên web và app dùng `/eeg-datasets` để lưu tóm tắt và ghi chú. Không đưa dự đoán vào `groundTruthLabel` trong thao tác này. Chức năng chuyên môn lưu mẫu vào kho nghiên cứu vẫn riêng. Không sửa dữ liệu lịch sử đã có.

## Kiểm tra trước khi đưa lên môi trường dùng thử

- Build bằng `npm ci`, `npm run db:generate -w server`, `npm run build` và `npm run build:mobile`. Compose dùng các service `qeeg_service`, `server`, `client`. Cần build lại cả ba, phát hành bản app riêng và kiểm tra URL HTTPS.
- Chạy `python -m pytest -q tests/test_headband_review.py tests/test_qeeg_service.py` tại `qeeg_service`, `npm test -w client` tại gốc và bài `server/tests/recording_review.test.ts` trong môi trường test. Chỉ dùng database kiểm thử biệt lập nếu chạy bộ test server mặc định vì script thiết lập lại dữ liệu.
- Đã kiểm tra tại máy phát triển bằng tín hiệu giả lập, so với runner gốc ở 2, 5, 10 và 19 Hz trong 300 giây. Điểm Global, Local, cờ chất lượng và mốc đánh dấu trùng khớp. Kiểm tra giao diện riêng trong Chromium ở 360 và 1.100 px, giả lập phiên đăng nhập, gọi Express và FastAPI thật. Các bài này xác nhận tích hợp phần mềm.
- Chưa thử trên APK, phần cứng thật, tài khoản thật với PostgreSQL hoặc máy chủ công khai. Trước pilot hãy kiểm thử phân quyền bằng hai tài khoản, thu hồi quyền bác sĩ, giới hạn tải đồng thời, mạng chập chờn và replay cùng file từ headband đã xác minh dây.

## Góp ý cho nhóm sản phẩm

1. Tách hẳn dữ liệu mẫu khỏi màn hình bệnh nhân. Luồng qEEG cũ vẫn có thể mở một ca mẫu ban đầu. Nên để người dùng chọn đo, tải file hoặc xem minh họa trước khi có kết quả.
2. Chỉ hiển thị “đã gửi” sau khi server xác nhận đúng người nhận và quyền xem. Nếu bổ sung chia sẻ sóng gốc, cần có lựa chọn rõ ràng, thời hạn truy cập, thu hồi và nhật ký. Hiện phần lịch sử cá nhân chỉ lưu bản tóm tắt.
3. Rà lại nguồn các mẫu TRAIN cũ trước khi huấn luyện. Phân biệt nhãn do model đề xuất, phản hồi của người dùng và nhãn chuyên gia xác nhận. Chưa có bằng chứng từ lần tích hợp này rằng những bản ghi cũ đã thực sự được sử dụng để huấn luyện.
4. Ưu tiên xác minh đường dữ liệu 8 kênh từ firmware và xuất kèm số mẫu, vị trí dây, đơn vị, tần số, điện cực tham chiếu. Sau đó mới so sánh phiên bản AI trên cùng bản ghi thực tế.
