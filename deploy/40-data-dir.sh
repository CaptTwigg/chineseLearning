#!/bin/sh
# Make the progress volume writable by nginx (works for named volumes and bind mounts).
mkdir -p /data/tmp
chown -R nginx:nginx /data
