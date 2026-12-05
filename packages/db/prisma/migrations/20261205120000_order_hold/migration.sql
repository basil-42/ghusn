-- حجز مؤقت قبل إرفاق إشعار الدفع (D-187)
ALTER TYPE "OrderStatus" ADD VALUE 'HOLD' BEFORE 'NEW';
