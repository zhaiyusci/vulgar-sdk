cmake_minimum_required(VERSION 3.21)
project(vulgar_embed LANGUAGES C CXX)

find_package(Qt6 6.8 REQUIRED COMPONENTS Widgets WebEngineWidgets Network Pdf)

set(VN_ASSETS_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../dist/assets" CACHE PATH
    "Vulgar SDK web assets built with npm run build")

add_library(vulgar_embed SHARED vulgar.cpp vulgar.h assetserver.cpp assetserver.h)
target_compile_features(vulgar_embed PRIVATE cxx_std_17)
target_include_directories(vulgar_embed PUBLIC
  "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}>"
  "$<INSTALL_INTERFACE:include>")
target_compile_definitions(vulgar_embed PRIVATE VN_BUILD NOMINMAX)
target_link_libraries(vulgar_embed PRIVATE Qt6::Widgets Qt6::WebEngineWidgets Qt6::Network Qt6::Pdf)

add_executable(vn_example example.c)
target_link_libraries(vn_example PRIVATE vulgar_embed)
if(WIN32)
  target_link_libraries(vulgar_embed PRIVATE user32)
  target_link_libraries(vn_example PRIVATE user32)
endif()

option(VN_BUILD_TESTS "Build the native editor integration test" OFF)
if(VN_BUILD_TESTS)
  enable_testing()
  add_executable(vn_test_block tests/block.cpp)
  target_compile_features(vn_test_block PRIVATE cxx_std_17)
  target_link_libraries(vn_test_block PRIVATE vulgar_embed Qt6::Core Qt6::Pdf)
  add_test(NAME native_block COMMAND vn_test_block "${VN_ASSETS_DIR}")
endif()

install(TARGETS vulgar_embed vn_example RUNTIME DESTINATION . LIBRARY DESTINATION . ARCHIVE DESTINATION lib)
install(FILES vulgar.h DESTINATION include)
install(FILES example.c DESTINATION examples)
install(DIRECTORY "${VN_ASSETS_DIR}/" DESTINATION assets)
install(FILES README.md DESTINATION .)
if(WIN32)
  install(FILES "Open formula editor.cmd" "Open document editor.cmd" "Open block editor.cmd" DESTINATION .)
endif()
