// The program inside the two applications: it hands over to the cypher-risk command. A compiled program, so that
// it can be signed and so that a Mac with an Apple chip does not ask for Rosetta, as it may for a script.
#include <unistd.h>
int main(void) {
  execl("/usr/local/bin/cypher-risk", "cypher-risk", ACTION, (char *)0);
  return 1;
}
