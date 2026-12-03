#!/bin/sh
set -eu
cd /certificates
if [ ! -f ca.crt ]; then
  openssl req -x509 -newkey rsa:3072 -nodes -keyout ca.key -out ca.crt -days 365 -subj '/CN=Reservio Local Development CA'
fi
for service in edge frontend gateway identity partners catalogue reservations payments notifications keycloak kafka kafka2 kafka3 monitoring; do
  mkdir -p "$service"
  if [ ! -f "$service/tls.crt" ]; then
    openssl req -new -newkey rsa:2048 -nodes -keyout "$service/tls.key" -out "$service/request.csr" -subj "/CN=$service"
    printf 'subjectAltName=DNS:%s,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth,clientAuth\n' "$service" > "$service/extensions.cnf"
    openssl x509 -req -in "$service/request.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -out "$service/tls.crt" -days 365 -extfile "$service/extensions.cnf"
    cat "$service/tls.key" "$service/tls.crt" > "$service/kafka.pem"
    rm "$service/request.csr" "$service/extensions.cnf"
  fi
  cp ca.crt "$service/ca.crt"
  chmod 644 "$service"/*
done
chmod 600 ca.key
echo 'Certificats locaux prêts ; aucune autorité ajoutée au système.'
