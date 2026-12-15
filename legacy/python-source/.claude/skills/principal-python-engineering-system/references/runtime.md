# Runtime references — Docker, systemd/NSSM
Docker (if a Docker/compose file exists or is being created): inspect image base · Dockerfile · build context · environment · volumes · networking · healthchecks · restart policy · logs · resource limits. A successful image build is NOT proof the app works: run the container, read its logs, check its health, perform one real action.

systemd / NSSM (if a unit or service exists or is being created): inspect ExecStart · WorkingDirectory · User · Environment/EnvironmentFile · Restart · RestartSec · dependency ordering · logs. Verify status, logs, restart behavior, and reboot behavior when relevant.
