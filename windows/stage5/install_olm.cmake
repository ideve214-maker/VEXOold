# Include AFTER INSTALL_BUNDLE_LIB_DIR is defined in current windows/CMakeLists.txt.
set(VEXO_OLM_DLL "${CMAKE_CURRENT_LIST_DIR}/native/vexo_olm_bridge.dll")
if(NOT EXISTS "${VEXO_OLM_DLL}")
  message(FATAL_ERROR "Build stage5 native DLL before enabling FRB.")
endif()
install(FILES "${VEXO_OLM_DLL}" DESTINATION "${INSTALL_BUNDLE_LIB_DIR}" COMPONENT Runtime)
