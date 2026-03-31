export default function SignupPage() {
  const disciplines = ['Mechanical', 'Electrical', 'Robotics', 'Civil', 'Aerospace', 'Student', 'Maker/Hobbyist']

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-10">
          <div className="w-10 h-10 bg-caddy-wine rounded-lg flex items-center justify-center mx-auto mb-4">
            <span className="text-caddy-bone font-bold mono">C</span>
          </div>
          <h1 className="text-3xl font-bold mb-2">Join CADDY</h1>
          <p className="mono text-xs text-caddy-light">Your smart digital coworker for engineering design.</p>
        </div>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block mono text-[10px] text-caddy-light mb-1.5">FIRST NAME</label>
              <input className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="Ada" />
            </div>
            <div>
              <label className="block mono text-[10px] text-caddy-light mb-1.5">LAST NAME</label>
              <input className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="Lovelace" />
            </div>
          </div>
          <div>
            <label className="block mono text-[10px] text-caddy-light mb-1.5">EMAIL</label>
            <input type="email" className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="engineer@company.com" />
          </div>
          <div>
            <label className="block mono text-[10px] text-caddy-light mb-1.5">PASSWORD</label>
            <input type="password" className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none" placeholder="••••••••" />
          </div>
          <div>
            <label className="block mono text-[10px] text-caddy-light mb-1.5">DISCIPLINE</label>
            <select className="w-full bg-caddy-dark border border-caddy-gray rounded-lg px-4 py-3 mono text-sm text-caddy-bone focus:border-caddy-wine focus:outline-none">
              <option value="">Select your discipline</option>
              {disciplines.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <button className="w-full bg-caddy-wine text-caddy-bone py-3 rounded-lg mono text-sm font-medium hover:bg-caddy-wine-bright transition btn-press">
            Create Account — Free
          </button>
          <p className="text-center mono text-[10px] text-caddy-light/40">
            By joining, you agree to CADDY's Terms and Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  )
}
