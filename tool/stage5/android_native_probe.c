// Run only in a fresh temporary directory. Never opens an application database.
#include <dlfcn.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef struct sqlite3 sqlite3;
typedef int (*callback)(void *, int, char **, char **);
static int (*open_db)(const char *, sqlite3 **);
static int (*close_db)(sqlite3 *);
static int (*exec_sql)(sqlite3 *, const char *, callback, void *, char **);
static int32_t (*frb_hash)(void);

#define CHECK(expr) do { if (!(expr)) { \
  fprintf(stderr, "FAIL native probe line %d\n", __LINE__); return 1; \
} } while (0)

static int nonempty(void *ok, int n, char **values, char **names) {
  (void)names;
  *(int *)ok = n == 1 && values[0] && values[0][0];
  return 0;
}

static int marker(void *ok, int n, char **values, char **names) {
  (void)names;
  *(int *)ok = n == 1 && values[0] && strcmp(values[0], "42") == 0;
  return 0;
}

static int set_key(sqlite3 *db, const unsigned char *key) {
  char sql[100] = "PRAGMA key = \"x'";
  size_t offset = strlen(sql);
  for (int i = 0; i < 32; i++) {
    snprintf(sql + offset + 2 * i, 3, "%02x", key[i]);
  }
  strcat(sql, "'\";");
  return exec_sql(db, sql, NULL, NULL, NULL);
}

int main(int argc, char **argv) {
  CHECK(argc == 2);
  void *frb = dlopen("./libvexo_olm_bridge.so", RTLD_NOW | RTLD_LOCAL);
  CHECK(frb && dlsym(frb, "frb_pde_ffi_dispatcher_primary"));
  frb_hash = dlsym(frb, "frb_get_rust_content_hash");
  CHECK(frb_hash && frb_hash() == strtol(argv[1], NULL, 10));
  puts("PASS FRB_LOAD_AND_HASH");

  void *cipher = dlopen("./libsqlcipher.so", RTLD_NOW | RTLD_LOCAL);
  CHECK(cipher);
  open_db = dlsym(cipher, "sqlite3_open");
  exec_sql = dlsym(cipher, "sqlite3_exec");
  close_db = dlsym(cipher, "sqlite3_close");
  CHECK(open_db && exec_sql && close_db);
  unsigned char key[32];
  int fd = open("/dev/urandom", O_RDONLY);
  CHECK(fd >= 0 && read(fd, key, sizeof key) == sizeof key);
  close(fd);
  const char *path = "probe.db";
  fd = open(path, O_CREAT | O_EXCL | O_RDWR, 0600);
  CHECK(fd >= 0);
  close(fd);
  sqlite3 *db = NULL;
  int ok = 0;
  CHECK(open_db(path, &db) == 0 && set_key(db, key) == 0);
  CHECK(exec_sql(db, "PRAGMA cipher_version", nonempty, &ok, NULL) == 0 && ok);
  CHECK(exec_sql(db, "CREATE TABLE probe(v); INSERT INTO probe VALUES(42);",
                 NULL, NULL, NULL) == 0 && close_db(db) == 0);
  puts("PASS SQLCIPHER_VERSION_AND_WRITE");

  key[0] ^= 1;
  CHECK(open_db(path, &db) == 0 && set_key(db, key) == 0);
  CHECK(exec_sql(db, "SELECT v FROM probe", NULL, NULL, NULL) == 26); // SQLITE_NOTADB
  CHECK(close_db(db) == 0);
  key[0] ^= 1;
  ok = 0;
  CHECK(open_db(path, &db) == 0 && set_key(db, key) == 0);
  CHECK(exec_sql(db, "SELECT v FROM probe", marker, &ok, NULL) == 0 && ok);
  CHECK(close_db(db) == 0);
  CHECK(unlink(path) == 0);
  puts("PASS WRONG_KEY_REJECTED_ORIGINAL_RECOVERED");
  return 0;
}
