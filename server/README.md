# Toán Tư Duy Lớp 3 — Website MVP

## Chức năng
- Học sinh: chọn chủ đề, làm bài, kiểm tra đáp án, xem giải thích và kết quả.
- Phụ huynh: thêm/sửa/xóa câu hỏi, nhập file Word `.docx`, sao lưu dữ liệu JSON.
- Dữ liệu lưu tại trình duyệt hiện tại bằng `localStorage`, không cần tài khoản/backend.

## Chạy project
Yêu cầu Node.js 20.19+ (khuyến nghị Node 22) và npm.

```bash
npm install
npm run dev
```
Mở URL Vite hiển thị trong terminal, thường là http://localhost:5173.

Build production:
```bash
npm run build
npm run preview
```
Thư mục deploy là `dist/`, có thể triển khai lên Vercel hoặc Netlify.

## Định dạng file Word
Mỗi câu hỏi là các đoạn văn riêng trong file `.docx`:

```text
Câu 1: Tính nhanh 25 × 4 + 25 × 6
Đáp án: 250
Giải thích: Đặt 25 làm thừa số chung: 25 × (4 + 6) = 250.

Câu 2: Điền số tiếp theo: 3, 6, 12, 24, __
Đáp án: 48
Giải thích: Mỗi số gấp đôi số đứng trước nên 24 × 2 = 48.
```

Mỗi câu bắt đầu bằng `Câu 1:`, dòng đáp án bắt đầu bằng `Đáp án:` hoặc `Answer:`, dòng giải thích không bắt buộc. MVP hiện nhập văn bản cơ bản, chưa hỗ trợ ảnh, bảng hoặc công thức Word phức tạp.

## Lưu trữ và giới hạn
- Dữ liệu lưu trên trình duyệt và thiết bị đang sử dụng, không tự đồng bộ qua thiết bị khác.
- Dùng nút **Tải bản sao lưu** để xuất JSON định kỳ.
- Xóa dữ liệu trình duyệt có thể làm mất dữ liệu.
- Đáp án được so khớp sau khi chuẩn hóa khoảng trắng, chữ hoa/thường và dấu chấm/phẩy.
- Lời giải do phụ huynh cung cấp; MVP chưa tự tạo lời giải bằng AI.
