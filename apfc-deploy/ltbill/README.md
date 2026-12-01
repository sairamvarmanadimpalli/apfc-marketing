# Saved APEPDCL LT bill lookup

`ltbill.py` answers the calculator from the bulk tool's saved bill pages. It never contacts APEPDCL,
so results are only as new as the last successful bulk fetch (each reply carries its bill month).

Install on the server (as root):

1. Copy `ltbill.py` to `/opt/apfc-ltbill/` and `apfc-ltbill.service` to `/etc/systemd/system/`.
2. `nice -n 19 ionice -c3 /opt/apfc-tool/venv/bin/python -B /opt/apfc-ltbill/ltbill.py build-mf`
3. `systemctl daemon-reload && systemctl enable --now apfc-ltbill`
4. In the `apfc-api.deepandwide.in` nginx vhost add, then `nginx -t && systemctl reload nginx`:

```nginx
limit_req_zone $binary_remote_addr zone=ltbill:10m rate=6r/m;   # top of the file

    location = /lt-bill {                                        # inside the 443 server block
        limit_req zone=ltbill burst=4 nodelay;
        limit_req_status 429;
        proxy_pass http://127.0.0.1:8620;
        proxy_set_header X-Real-IP $remote_addr;
    }
```

Re-run step 2 and restart the service after a new bulk fetch.

To switch it off: `systemctl disable --now apfc-ltbill`.
