# Local Tuya transport patch

This directory contains the distributed JavaScript and declarations from @open-tuya/local 0.2.2 (MIT license included). The only functional change adds an optional localAddress argument to its TCP connection, so LumaByte can bind lamp traffic to the selected physical Ethernet address. Protocol handling and client queues remain upstream behavior. Review this patch when updating the dependency.
