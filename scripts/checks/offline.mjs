// 仅在测试子进程中使用占位地址，避免继承开发库或生产库配置。
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:1/test';
