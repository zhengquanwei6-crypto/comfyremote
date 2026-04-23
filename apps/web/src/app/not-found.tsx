export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-6xl font-bold">404</h1>
      <p className="text-muted-foreground">页面未找到</p>
      <a
        href="/"
        className="text-sm text-primary underline underline-offset-4 hover:text-primary/80"
      >
        返回首页
      </a>
    </main>
  );
}
