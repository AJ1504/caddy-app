export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <div className="w-10 h-10 bg-caddy-wine rounded-lg flex items-center justify-center mx-auto mb-4">
            <span className="text-caddy-bone font-bold mono">C</span>
          </div>
          <h1 className="text-3xl font-bold mb-2">Welcome back</h1>
          <p className="mono text-xs text-caddy-light">Sign in to your CADDY account</p>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block mono text-[10px] text-caddy-light mb-1.5">EMAIL</label>
            <input type="email" className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="engineer@company.com" />
          </div>
          <div>
            <label className="block mono text-[10px] text-caddy-light mb-1.5">PASSWORD</label>
            <input type="password" className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="••••••••" />
          </div>
          <button className="w-full bg-caddy-wine text-caddy-bone py-3 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition btn-press">
            Sign In
          </button>
          <p className="text-center mono text-xs text-caddy-light">
            Don't have an account? <a href="/signup" className="text-caddy-wine hover:underline">Get Started</a>
          </p>
        </div>
      </div>
    </div>
  )
}
